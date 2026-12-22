import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  EventInput,
  MeetingPreview,
  MeetingSchedule,
  PublishResult,
  TeamEvent,
} from '@repo/contracts/events';
import { and, asc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { type AppDatabase, DatabaseService } from '../database/database.service.js';
import { eventHourCategory, eventType } from '../database/schema/enums.js';
import { events } from '../database/schema/events.js';
import { seasons } from '../database/schema/seasons.js';
import { parseInstant } from '../instant.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { expandMeetingSchedule } from './recurring-meetings.js';

export type { EventInput } from '@repo/contracts/events';
export type EventUpdate = Partial<EventInput>;

@Injectable()
export class EventsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly authorization: SeasonAuthorizationService,
  ) {}

  private selectEvents() {
    return this.database.db
      .select({
        id: events.id,
        seasonId: events.season_id,
        seasonName: seasons.name,
        name: events.name,
        description: events.description,
        location: events.location,
        timeZone: events.time_zone,
        startsAt: events.starts_at,
        endsAt: events.ends_at,
        eventType: events.event_type,
        hourCategory: events.hour_category,
        status: events.status,
        managedOutreach: sql<boolean>`${events.outreach_capacity} IS NOT NULL`,
        createdBy: events.created_by,
        createdAt: events.created_at,
        updatedAt: events.updated_at,
      })
      .from(events)
      .innerJoin(seasons, eq(events.season_id, seasons.id));
  }

  async list(): Promise<TeamEvent<Date>[]> {
    return this.selectEvents().orderBy(asc(events.starts_at), asc(events.id));
  }

  async create(input: EventInput, actorId: string) {
    await this.requireTeamAdmin(actorId);
    const event = this.normalizeCreate(input);
    await this.requireSeason(event.seasonId);

    const [created] = await this.database.db
      .insert(events)
      .values({
        season_id: event.seasonId,
        name: event.name,
        description: event.description,
        location: event.location,
        time_zone: event.timeZone,
        starts_at: event.startsAt,
        ends_at: event.endsAt,
        event_type: event.eventType,
        hour_category: event.hourCategory,
        created_by: actorId,
      })
      .returning({ id: events.id });
    if (!created) throw new Error('Event insert did not return a row');
    return this.findById(created.id);
  }

  async previewRecurring(input: unknown, actorId: string) {
    await this.requireTeamAdmin(actorId);
    return this.planRecurring(input, this.database.db);
  }

  async publishRecurring(input: unknown, actorId: string): Promise<PublishResult> {
    await this.requireTeamAdmin(actorId);
    return this.database.db.transaction(async (tx) => {
      const seasonId = this.scheduleSeasonId(input);
      // Serialize publishes for this season so a retry can recognize its existing meetings.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext('recurring-meetings'), ${seasonId})`,
      );
      await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtext('basecamp-season-dates'))`);
      const plan = await this.planRecurring(input, tx, seasonId);
      const pending = plan.meetings.filter((meeting) => !meeting.alreadyScheduled);
      if (pending.length) {
        await tx.insert(events).values(
          pending.map((meeting) => ({
            season_id: seasonId,
            name: plan.name,
            location: plan.location,
            starts_at: meeting.startsAt,
            ends_at: meeting.endsAt,
            event_type: 'meeting' as const,
            hour_category: 'meeting' as const,
            created_by: actorId,
          })),
        );
      }
      return { published: pending.length, alreadyScheduled: plan.meetings.length - pending.length };
    });
  }

  private scheduleSeasonId(input: unknown) {
    return this.validateSeasonId((input as Partial<MeetingSchedule> | null)?.seasonId);
  }

  private async planRecurring(
    input: unknown,
    db: Pick<AppDatabase, 'select'>,
    seasonId = this.scheduleSeasonId(input),
  ): Promise<MeetingPreview<Date>> {
    const details = input as Partial<MeetingSchedule>;
    const name = this.requiredText(details.name, 'Meeting name');
    const location = this.requiredText(details.location, 'Location');
    const [season] = await db
      .select({ startsOn: seasons.starts_on, endsOn: seasons.ends_on })
      .from(seasons)
      .where(eq(seasons.id, seasonId))
      .limit(1);
    if (!season) throw new NotFoundException('Season not found');

    const plan = expandMeetingSchedule(details, season, await this.authorization.timeZone(db));
    const first = plan.meetings[0]!;
    const last = plan.meetings.at(-1)!;

    const existing = await db
      .select({ startsAt: events.starts_at, endsAt: events.ends_at })
      .from(events)
      .where(
        and(
          eq(events.season_id, seasonId),
          eq(events.name, name),
          eq(events.location, location),
          eq(events.event_type, 'meeting'),
          eq(events.hour_category, 'meeting'),
          eq(events.status, 'scheduled'),
          gte(events.starts_at, first.startsAt),
          lte(events.starts_at, last.startsAt),
        ),
      );
    const datePair = (meeting: { startsAt: Date; endsAt: Date }) =>
      `${meeting.startsAt.getTime()}:${meeting.endsAt.getTime()}`;
    const saved = new Set(existing.map(datePair));
    return {
      name,
      location,
      breaks: plan.breaks,
      meetings: plan.meetings.map((meeting) => ({
        ...meeting,
        alreadyScheduled: saved.has(datePair(meeting)),
      })),
    };
  }

  async update(id: number, input: EventUpdate, actorId: string) {
    await this.requireTeamAdmin(actorId);
    const before = await this.findRawById(id);
    if (before.outreach_capacity != null)
      throw new ForbiddenException('Manage this opportunity from Outreach');
    const update = this.normalizeUpdate(input, before);

    if (update.season_id !== undefined) await this.requireSeason(update.season_id);
    await this.database.db
      .update(events)
      .set({ ...update, updated_at: new Date() })
      .where(eq(events.id, id));
    return this.findById(id);
  }

  async removeMeeting(id: number, actorId: string) {
    await this.requireTeamAdmin(actorId);
    // Keep eligibility in the delete so a concurrent cancellation wins if it commits first.
    try {
      const [removed] = await this.database.db
        .delete(events)
        .where(
          and(
            eq(events.id, id),
            inArray(events.event_type, ['meeting', 'extra_meeting']),
            eq(events.status, 'scheduled'),
            isNull(events.outreach_capacity),
          ),
        )
        .returning({ id: events.id });
      if (removed) return removed;
    } catch (error) {
      // PostgreSQL rejects linked records, including attendance added during confirmation.
      const cause = error instanceof Error ? error.cause : undefined;
      if (cause && typeof cause === 'object' && 'code' in cause && cause.code === '23503') {
        throw new ConflictException(
          'This meeting has linked records and cannot be removed. Attendance and absence history must be preserved.',
        );
      }
      throw error;
    }
    await this.findRawById(id);
    throw new ConflictException('Only scheduled meetings can be removed.');
  }

  async cancel(id: number, actorId: string) {
    await this.requireTeamAdmin(actorId);
    const [cancelled] = await this.database.db
      .update(events)
      .set({ status: 'cancelled', updated_at: new Date() })
      .where(and(eq(events.id, id), isNull(events.outreach_capacity)))
      .returning({ id: events.id });
    if (!cancelled) {
      const event = await this.findRawById(id);
      if (event.outreach_capacity != null) {
        throw new ForbiddenException('Manage this opportunity from Outreach');
      }
      throw new NotFoundException('Event not found');
    }
    return this.findById(id);
  }

  private async requireTeamAdmin(userId: string): Promise<void> {
    if (!(await this.authorization.allows(userId, 'team.manage')))
      throw new ForbiddenException('Team Admin access is required');
  }

  private async requireSeason(seasonId: number): Promise<void> {
    const [season] = await this.database.db
      .select({ id: seasons.id })
      .from(seasons)
      .where(eq(seasons.id, seasonId))
      .limit(1);
    if (!season) throw new NotFoundException('Season not found');
  }

  private async findById(id: number): Promise<TeamEvent<Date>> {
    const [event] = await this.selectEvents().where(eq(events.id, id)).limit(1);
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  private async findRawById(id: number) {
    const [event] = await this.database.db.select().from(events).where(eq(events.id, id)).limit(1);
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  normalizeCreate(input: EventInput): Required<EventInput<Date>> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Event details are required');
    }
    return this.normalizeFields(input);
  }

  private normalizeFields(
    input: EventUpdate,
    before?: typeof events.$inferSelect,
  ): Required<EventInput<Date>> {
    function parse<T>(value: unknown, normalize: (value: unknown) => T, saved?: T): T {
      return value === undefined && saved !== undefined ? saved : normalize(value);
    }

    const event = {
      seasonId: parse(input.seasonId, (value) => this.validateSeasonId(value), before?.season_id),
      name: parse(input.name, (value) => this.requiredText(value, 'Name'), before?.name),
      timeZone: parse(input.timeZone, (value) => this.eventTimeZone(value), before?.time_zone),
      location: parse(
        input.location,
        (value) => this.requiredText(value, 'Location'),
        before?.location,
      ),
      description: parse(
        input.description,
        (value) => this.optionalDescription(value),
        before?.description,
      ),
      startsAt: parse(
        input.startsAt,
        (value) => parseInstant(value, 'Start time'),
        before?.starts_at,
      ),
      endsAt: parse(input.endsAt, (value) => parseInstant(value, 'End time'), before?.ends_at),
      eventType: input.eventType === undefined ? before?.event_type : input.eventType,
      hourCategory: input.hourCategory === undefined ? before?.hour_category : input.hourCategory,
    };
    if (event.endsAt <= event.startsAt) {
      throw new BadRequestException('End time must be after start time');
    }
    if (event.eventType === undefined || !eventType.enumValues.includes(event.eventType)) {
      throw new BadRequestException('Choose a valid event type');
    }
    if (
      event.hourCategory === undefined ||
      !eventHourCategory.enumValues.includes(event.hourCategory)
    ) {
      throw new BadRequestException('Choose a valid hour contribution');
    }
    return { ...event, eventType: event.eventType, hourCategory: event.hourCategory };
  }

  private normalizeUpdate(
    input: EventUpdate,
    before: typeof events.$inferSelect,
  ): Partial<typeof events.$inferInsert> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Event changes are required');
    }
    const event = this.normalizeFields(input, before);
    const update: Partial<typeof events.$inferInsert> = {};
    if (input.timeZone !== undefined) update.time_zone = event.timeZone;
    if (input.seasonId !== undefined) update.season_id = event.seasonId;
    if (input.name !== undefined) update.name = event.name;
    if (input.description !== undefined) update.description = event.description;
    if (input.location !== undefined) update.location = event.location;
    if (input.eventType !== undefined) update.event_type = event.eventType;
    if (input.hourCategory !== undefined) update.hour_category = event.hourCategory;
    if (input.startsAt !== undefined) update.starts_at = event.startsAt;
    if (input.endsAt !== undefined) update.ends_at = event.endsAt;
    if (Object.keys(update).length === 0)
      throw new BadRequestException('Event changes are required');
    return update;
  }

  private eventTimeZone(value: unknown): string | null {
    if (value == null) return null;
    if (typeof value === 'string' && (value === 'UTC' || value.includes('/'))) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return value;
      } catch {
        // Invalid IANA zone.
      }
    }
    throw new BadRequestException('Choose a valid IANA time zone');
  }

  private validateSeasonId(value: unknown): number {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > 2_147_483_647
    ) {
      throw new BadRequestException('Choose a valid season');
    }
    return value;
  }

  private requiredText(value: unknown, field: string): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw new BadRequestException(`${field} is required`);
    }
    return value.trim();
  }

  private optionalDescription(value: unknown): string | null {
    if (value == null) return null;
    if (typeof value !== 'string') throw new BadRequestException('Description must be text');
    return value.trim() || null;
  }
}

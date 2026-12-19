import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ProgramsView } from '@repo/contracts/outreach';
import {
  and,
  asc,
  count,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import { DatabaseService } from '../database/database.service.js';
import {
  attendance,
  events,
  outreachProgramMemberships as memberships,
  outreachSwaps,
  outreachPrograms as programs,
  outreachRegistrations as registrations,
  outreachSchedules as schedules,
  user,
} from '../database/schema/index.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';
import { isStaff, isStudent, OutreachService, type Transaction as Tx } from './outreach.service.js';
import { planSessions } from './programs-schedule.js';

type Season = { id: number; starts_on: string; ends_on: string };
const label = z.string().trim().min(1).max(250);
const program = z.object({
  name: label,
  location: label,
  partnerName: label,
  peopleReached: z.int().min(0).max(2147483647).nullish(),
  type: z.enum(['school', 'mentorship', 'other']),
  description: z.string().trim().max(5000).nullish(),
  leadUserId: label.nullish(),
  firstProgram: z.enum(['FLL', 'FTC']).nullish(),
  teamNumber: z.string().trim().max(50).nullish(),
  allowSwaps: z.boolean().optional(),
  status: z.enum(['active', 'paused', 'archived']).default('active'),
});
const range = z.object({ startsOn: z.iso.date(), endsOn: z.iso.date() });
const volunteer = range.extend({ userId: label, role: z.enum(['regular', 'substitute']) });
const details = z.object({
  location: label,
  capacity: z.int().min(1).max(10000),
  leadMinutes: z.int().min(0).max(525600),
  supervisorUserId: label.nullish(),
  startsAt: z.iso.time({ precision: -1 }),
  endsAt: z.iso.time({ precision: -1 }),
});
const schedule = range.extend({
  ...details.shape,
  days: z.array(z.int().min(0).max(6)).min(1).max(7),
  intervalWeeks: z.union([z.literal(1), z.literal(2)]),
  breaks: z
    .array(range.extend({ name: label.max(100) }))
    .max(24)
    .default([]),
});
const change = details.partial().extend({
  scope: z.enum(['one', 'following', 'all']),
  cancel: z.boolean(),
  date: z.iso.date().optional(),
});

function parse<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new BadRequestException(`${issue.path.join('.') || 'Program'}: ${issue.message}`);
  }
  return result.data;
}

const seasonRange = (season: Season) => ({ startsOn: season.starts_on, endsOn: season.ends_on });
const displayName = sql<string>`coalesce(${user.preferredName}, ${user.name})`;

@Injectable()
export class ProgramsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly outreach: OutreachService,
  ) {}

  async list(actor: string): Promise<ProgramsView<Date>> {
    const db = this.database.db;
    const now = new Date();
    const current = await this.outreach.currentSeason(db, now);
    const role = current && (await this.outreach.role(db, actor, current.id, now));
    const staff = isStaff(role);
    if (!current || (!staff && !isStudent(role))) {
      return { season: null, programs: [], students: [], memberships: [], marks: [] };
    }
    const season = { id: current.id, ...seasonRange(current) };
    const directory = db
      .select({
        id: programs.id,
        name: programs.name,
        description: programs.description,
        type: programs.program_type,
        partnerName: programs.partner_name,
        peopleReached: programs.people_reached,
        firstProgram: programs.first_program,
        teamNumber: programs.team_number,
        location: programs.default_location,
        leadUserId: programs.lead_user_id,
        allowSwaps: programs.allow_swaps,
        status: programs.status,
      })
      .from(programs)
      .where(staff ? undefined : eq(programs.status, 'active'))
      .orderBy(asc(programs.name), asc(programs.id));
    if (!staff)
      return { season, programs: await directory, students: [], memberships: [], marks: [] };
    const [programsList, students, roster, marks] = await Promise.all([
      directory,
      this.outreach.eligibleStudents(db, season.id, now),
      db
        .select({
          id: memberships.id,
          userId: memberships.user_id,
          name: displayName,
          programId: memberships.program_id,
          role: memberships.role,
          startsOn: memberships.starts_on,
          endsOn: memberships.ends_on,
          endedAt: memberships.ended_at,
        })
        .from(memberships)
        .innerJoin(user, eq(memberships.user_id, user.id))
        .where(eq(memberships.season_id, season.id))
        .orderBy(asc(user.name), asc(memberships.id)),
      db
        .select({
          eventId: registrations.event_id,
          userId: registrations.user_id,
          name: displayName,
          source: registrations.registration_source,
          outcome: registrations.attendance_outcome,
          creditedHours: sql<number>`coalesce(coalesce(${attendance.credited_seconds}, extract(epoch from (${attendance.checked_out_at} - ${attendance.checked_in_at}))) / 3600, 0)::float8`,
        })
        .from(registrations)
        .innerJoin(events, eq(events.id, registrations.event_id))
        .innerJoin(user, eq(user.id, registrations.user_id))
        .leftJoin(attendance, eq(attendance.id, registrations.attendance_id))
        .where(
          and(
            isNotNull(events.outreach_program_id),
            eq(events.status, 'scheduled'),
            isNull(registrations.withdrawn_at),
          ),
        )
        .orderBy(asc(events.starts_at), asc(user.name)),
    ]);
    return { season, programs: programsList, students, memberships: roster, marks };
  }

  private async checkStaff(tx: Tx, seasonId: number, now: Date, id?: string | null) {
    if (!id) return;
    const role = await this.outreach.role(tx, id, seasonId, now);
    if (!isStaff(role)) throw new BadRequestException('Choose an active mentor or Team Admin');
  }

  private async find(tx: Tx, id: number, active = false) {
    const [found] = await tx.select().from(programs).where(eq(programs.id, id));
    if (!found) throw new NotFoundException('Program not found');
    if (active && found.status !== 'active')
      throw new ConflictException('Activate this program before adding sessions or volunteers');
    return found;
  }

  save(actor: string, input: unknown, id?: number) {
    return this.outreach.transaction(async (tx, now) => {
      const season = await this.outreach.requireStaff(tx, actor, now);
      const data = parse(program, input);
      await this.checkStaff(tx, season.id, now, data.leadUserId);
      const fields = {
        name: data.name,
        default_location: data.location,
        description: data.description || null,
        partner_name: data.partnerName,
        people_reached: data.peopleReached,
        program_type: data.type,
        status: data.status,
        lead_user_id: data.leadUserId ?? null,
        first_program: data.firstProgram ?? null,
        team_number: data.teamNumber || null,
        allow_swaps: data.allowSwaps,
      };
      if (id === undefined) {
        const [created] = await tx
          .insert(programs)
          .values({ ...fields, created_by: actor })
          .returning({ id: programs.id });
        return created;
      }
      const existing = await this.find(tx, id);
      await tx
        .update(programs)
        .set({ ...fields, updated_at: now })
        .where(eq(programs.id, id));
      if (existing.allow_swaps && data.allowSwaps === false) {
        await tx
          .update(outreachSwaps)
          .set({ status: 'expired', resolved_at: now })
          .where(
            and(
              eq(outreachSwaps.status, 'pending'),
              inArray(
                outreachSwaps.event_id,
                tx
                  .select({ id: events.id })
                  .from(events)
                  .where(
                    and(
                      eq(events.outreach_program_id, id),
                      eq(events.status, 'scheduled'),
                      gt(events.starts_at, now),
                    ),
                  ),
              ),
            ),
          );
      }
      return { id };
    });
  }

  private async programEvents(tx: Tx, id: number, seasonId: number) {
    return tx
      .select()
      .from(events)
      .where(and(eq(events.outreach_program_id, id), eq(events.season_id, seasonId)))
      .orderBy(asc(events.starts_at));
  }

  schedule(actor: string, id: number, input: unknown, preview: boolean) {
    return this.outreach.transaction(async (tx, now) => {
      const season = await this.outreach.requireStaff(tx, actor, now);
      const found = await this.find(tx, id, true);
      const data = parse(schedule, input);
      await this.checkStaff(tx, season.id, now, data.supervisorUserId);
      const zone = await this.outreach.timeZone(tx);
      const sessions = planSessions(data, seasonRange(season), zone);
      const dates = sessions.map((session) => session.date);
      if (sessions[0].startsAt <= now)
        throw new BadRequestException('Choose future dates within the current season');

      // Even a moved or cancelled session owns its original slot. A retry must never recreate it.
      const prior = await this.programEvents(tx, id, season.id);
      const originalSlots = new Map(
        prior.map((event) => [+(event.original_starts_at ?? event.starts_at), event]),
      );
      const existing = sessions.map((session) => originalSlots.get(+session.startsAt));
      const scheduleId = existing[0]?.outreach_schedule_id;
      if (
        scheduleId &&
        existing.every((event) => event?.outreach_schedule_id === scheduleId) &&
        prior.filter((event) => event.outreach_schedule_id === scheduleId).length ===
          sessions.length
      ) {
        const [series] = await tx.select().from(schedules).where(eq(schedules.id, scheduleId));
        if (
          series.capacity === data.capacity &&
          series.location === data.location &&
          series.local_end_time === data.endsAt &&
          series.registration_lead_minutes === data.leadMinutes &&
          series.supervisor_user_id === (data.supervisorUserId ?? null)
        ) {
          return { dates, scheduleId, published: 0 };
        }
      }
      if (
        existing.some(Boolean) ||
        sessions.some((session) =>
          prior.some(
            (event) =>
              event.status === 'scheduled' &&
              session.endsAt > event.starts_at &&
              session.startsAt < event.ends_at,
          ),
        )
      ) {
        throw new ConflictException(
          'A session already exists in this program at that time. Edit its schedule instead.',
        );
      }

      const roster = await tx
        .select({
          id: memberships.id,
          userId: memberships.user_id,
          start: memberships.starts_on,
          end: memberships.ends_on,
        })
        .from(memberships)
        .where(
          and(
            eq(memberships.program_id, id),
            eq(memberships.season_id, season.id),
            eq(memberships.role, 'regular'),
            isNull(memberships.ended_at),
          ),
        );
      const eligible = new Set(
        (await this.outreach.eligibleStudents(tx, season.id, now)).map((student) => student.id),
      );
      const expected = dates.map((date) =>
        roster.filter(
          (member) =>
            eligible.has(member.userId) &&
            member.start <= date &&
            (!member.end || member.end >= date),
        ),
      );
      if (expected.some((row) => row.length > data.capacity))
        throw new ConflictException('Capacity must accommodate the regular volunteers');
      if (preview) return { dates, published: 0 };
      const [series] = await tx
        .insert(schedules)
        .values({
          program_id: id,
          season_id: season.id,
          starts_on: data.startsOn,
          ends_on: data.endsOn,
          interval_weeks: data.intervalWeeks,
          days_of_week: [...new Set(data.days)],
          local_start_time: data.startsAt,
          local_end_time: data.endsAt,
          timezone: zone,
          location: data.location,
          capacity: data.capacity,
          registration_lead_minutes: data.leadMinutes,
          supervisor_user_id: data.supervisorUserId ?? null,
          exceptions: data.breaks,
          created_by: actor,
        })
        .returning({ id: schedules.id });
      const created = await tx
        .insert(events)
        .values(
          sessions.map((session) => ({
            season_id: season.id,
            event_type: 'outreach' as const,
            hour_category: 'outreach' as const,
            outreach_program_id: id,
            outreach_schedule_id: series.id,
            original_starts_at: session.startsAt,
            name: found.name,
            description: found.description,
            location: data.location,
            starts_at: session.startsAt,
            ends_at: session.endsAt,
            supervisor_user_id: data.supervisorUserId ?? null,
            outreach_capacity: data.capacity,
            registration_closes_at: new Date(+session.startsAt - data.leadMinutes * 60000),
            created_by: actor,
          })),
        )
        .returning({ id: events.id, start: events.starts_at });
      const eventIds = new Map(created.map((event) => [+event.start, event.id]));
      // At most 10,000 participants per session × four bound fields, below PostgreSQL's 65,535 limit.
      for (const [index, participants] of expected.entries()) {
        if (!participants.length) continue;
        const eventId = eventIds.get(+sessions[index].startsAt)!;
        await tx.insert(registrations).values(
          participants.map((member) => ({
            event_id: eventId,
            user_id: member.userId,
            membership_id: member.id,
            registration_source: 'roster',
          })),
        );
      }
      return { dates, scheduleId: series.id, published: created.length };
    });
  }

  add(actor: string, id: number, input: unknown) {
    return this.outreach.transaction(async (tx, now) => {
      const season = await this.outreach.requireStaff(tx, actor, now);
      await this.find(tx, id, true);
      const data = parse(volunteer, input);
      if (
        data.startsOn > data.endsOn ||
        data.startsOn < season.starts_on ||
        data.endsOn > season.ends_on
      ) {
        throw new BadRequestException('Choose a valid roster period within the current season');
      }
      const role = await this.outreach.role(tx, data.userId, season.id, now);
      if (!isStudent(role)) throw new BadRequestException('Choose an active student');
      const [existing] = await tx
        .select()
        .from(memberships)
        .where(
          and(
            eq(memberships.program_id, id),
            eq(memberships.season_id, season.id),
            eq(memberships.user_id, data.userId),
            isNull(memberships.ended_at),
            lte(memberships.starts_on, data.endsOn),
            or(isNull(memberships.ends_on), gte(memberships.ends_on, data.startsOn)),
          ),
        )
        .limit(1);
      if (existing)
        throw new ConflictException('This volunteer is already on the roster for those dates');
      const [member] = await tx
        .insert(memberships)
        .values({
          program_id: id,
          season_id: season.id,
          user_id: data.userId,
          role: data.role,
          starts_on: data.startsOn,
          ends_on: data.endsOn,
          created_by: actor,
        })
        .returning({ id: memberships.id });

      if (data.role === 'regular') {
        const zone = await this.outreach.timeZone(tx);
        const sessions = (await this.programEvents(tx, id, season.id)).filter((event) => {
          const date = localDateInTimeZone(event.starts_at, zone);
          return (
            event.status === 'scheduled' &&
            event.starts_at > now &&
            data.startsOn <= date &&
            date <= data.endsOn
          );
        });
        // A swapped-out registration still records a deliberate transfer. Only a
        // genuinely new assignment can be created through roster enrollment.
        const history = await tx
          .select({
            eventId: registrations.event_id,
            total: sql<number>`(count(*) filter (where ${registrations.withdrawn_at} is null))::int`,
            hasRecord: sql<boolean>`bool_or(${registrations.user_id} = ${data.userId})`,
          })
          .from(registrations)
          .innerJoin(events, eq(events.id, registrations.event_id))
          .where(
            and(
              eq(events.outreach_program_id, id),
              eq(events.season_id, season.id),
              gt(events.starts_at, now),
            ),
          )
          .groupBy(registrations.event_id);
        const byEvent = new Map(history.map((record) => [record.eventId, record]));
        const needed = sessions.filter((event) => !byEvent.get(event.id)?.hasRecord);
        for (const event of needed) {
          if ((byEvent.get(event.id)?.total ?? 0) >= (event.outreach_capacity ?? 0)) {
            throw new ConflictException(
              `The session on ${localDateInTimeZone(event.starts_at, zone)} is full. Adjust capacity before adding this volunteer.`,
            );
          }
        }
        for (let offset = 0; offset < needed.length; offset += 1000) {
          const batch = needed.slice(offset, offset + 1000);
          await tx.insert(registrations).values(
            batch.map((event) => ({
              event_id: event.id,
              user_id: data.userId,
              membership_id: member.id,
              registration_source: 'roster',
              registered_at: now,
            })),
          );
          await tx
            .update(outreachSwaps)
            .set({ status: 'expired', resolved_at: now })
            .where(
              and(
                inArray(
                  outreachSwaps.event_id,
                  batch.map((event) => event.id),
                ),
                eq(outreachSwaps.incoming_user_id, data.userId),
                eq(outreachSwaps.status, 'pending'),
              ),
            );
        }
      }
      return member;
    });
  }

  end(actor: string, id: number, membershipId: number) {
    return this.outreach.transaction(async (tx, now) => {
      const season = await this.outreach.requireStaff(tx, actor, now);
      const [member] = await tx
        .select()
        .from(memberships)
        .where(
          and(
            eq(memberships.id, membershipId),
            eq(memberships.program_id, id),
            eq(memberships.season_id, season.id),
          ),
        );
      if (!member) throw new NotFoundException('Roster membership not found');
      if (member.ended_at) return { id: membershipId };
      await tx.update(memberships).set({ ended_at: now }).where(eq(memberships.id, membershipId));
      // Ending membership prevents enrollment in new sessions. Existing
      // commitments can still be transferred through the normal swap workflow.
      return { id: membershipId };
    });
  }

  change(actor: string, id: number, eventId: number, input: unknown) {
    return this.outreach.transaction(async (tx, now) => {
      const season = await this.outreach.requireStaff(tx, actor, now);
      const data = parse(change, input);
      const all = await this.programEvents(tx, id, season.id);
      const selected = all.find((event) => event.id === eventId);
      if (!selected) throw new NotFoundException('Program session not found');
      if (selected.status !== 'scheduled' || selected.starts_at <= now)
        throw new ConflictException('Only upcoming sessions can change');
      if (data.scope !== 'one' && (!selected.outreach_schedule_id || data.date)) {
        throw new BadRequestException('Change the date of one session at a time');
      }
      const targets = all.filter(
        (event) =>
          event.id === eventId ||
          (data.scope !== 'one' &&
            event.outreach_schedule_id === selected.outreach_schedule_id &&
            event.status === 'scheduled' &&
            event.starts_at > now &&
            (data.scope === 'all' || event.starts_at >= selected.starts_at) &&
            (data.cancel || !event.is_schedule_override)),
      );
      const ids = targets.map((event) => event.id);
      if (data.cancel) {
        await tx
          .update(events)
          .set({ status: 'cancelled', is_schedule_override: true, updated_at: now })
          .where(inArray(events.id, ids));
        return { affected: targets.length };
      }
      await this.checkStaff(tx, season.id, now, data.supervisorUserId);
      if (data.capacity !== undefined) {
        const [over] = await tx
          .select({ id: registrations.event_id })
          .from(registrations)
          .where(and(inArray(registrations.event_id, ids), isNull(registrations.withdrawn_at)))
          .groupBy(registrations.event_id)
          .having(gt(count(), data.capacity))
          .limit(1);
        if (over)
          throw new ConflictException(
            'Capacity cannot be lower than the number already registered',
          );
      }
      const zone = await this.outreach.timeZone(tx);
      const time = new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: zone,
      });
      const changes = targets.map((event) => {
        const date = data.date ?? localDateInTimeZone(event.starts_at, zone);
        const [session] = planSessions(
          {
            startsOn: date,
            endsOn: date,
            days: [new Date(date).getUTCDay()],
            intervalWeeks: 1,
            breaks: [],
            startsAt: data.startsAt ?? time.format(event.starts_at),
            endsAt: data.endsAt ?? time.format(event.ends_at),
          },
          seasonRange(season),
          zone,
        );
        if (session.startsAt <= now) throw new BadRequestException('Choose a future start time');
        const lead =
          data.leadMinutes !== undefined
            ? data.leadMinutes * 60000
            : +event.starts_at - +event.registration_closes_at!;
        return {
          id: event.id,
          values: {
            starts_at: session.startsAt,
            ends_at: session.endsAt,
            location: data.location,
            outreach_capacity: data.capacity,
            supervisor_user_id: data.supervisorUserId,
            registration_closes_at: new Date(+session.startsAt - lead),
            updated_at: now,
            is_schedule_override: data.scope === 'one' || event.is_schedule_override,
          },
        };
      });
      // A prior single-date move can put two sessions on one day. Validate
      // the proposed times against each other as well as untouched sessions.
      const proposed = new Map(changes.map((item) => [item.id, item.values]));
      const timeline = all
        .filter((event) => event.status === 'scheduled')
        .map((event) => ({ id: event.id, slot: proposed.get(event.id) ?? event }))
        .sort((a, b) => +a.slot.starts_at - +b.slot.starts_at);
      if (
        timeline.some((current, index) => {
          const previous = timeline[index - 1];
          return (
            previous &&
            (proposed.has(previous.id) || proposed.has(current.id)) &&
            previous.slot.ends_at > current.slot.starts_at
          );
        })
      ) {
        throw new ConflictException('Another program session overlaps the new time');
      }
      for (const { id: eventId, values } of changes) {
        await tx.update(events).set(values).where(eq(events.id, eventId));
      }
      return { affected: changes.length };
    });
  }
}

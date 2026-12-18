import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { OpportunityInput, OpportunityPanels, OutreachView } from '@repo/contracts/outreach';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  isNotNull,
  isNull,
  lte,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { authorizationLock } from '../access/authorization-lock.js';
import { type AppDatabase, DatabaseService } from '../database/database.service.js';
import {
  attendance,
  events,
  outreachPrograms,
  outreachRegistrations,
  outreachSwaps,
  season_memberships,
  seasons,
  user,
} from '../database/schema/index.js';
import { TeamTimeZone } from '../database/team-time-zone.js';
import { EventsService } from '../events/events.service.js';
import { instant } from '../instant.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';
import { type CreditInput, writeOutreachCredit } from './outreach-credit.js';

const reachCount = z.int().min(0).max(2147483647).nullable();
const reachInput = z.strictObject({ peopleReached: reachCount, previous: reachCount });

const creditedHours = sql<number>`coalesce(round(coalesce(${attendance.credited_seconds}, extract(epoch from (${attendance.checked_out_at} - ${attendance.checked_in_at}))) / 3600, 2), 0)::float8`;

export type Transaction = Pick<AppDatabase, 'select' | 'insert' | 'update' | 'execute'>;

const outgoingUser = alias(user, 'outgoing_user');
const incomingUser = alias(user, 'incoming_user');

export const isStaff = (role?: string) => role === 'mentor' || role === 'team_admin';
export const isStudent = (role?: string) => role === 'student' || role === 'student_leader';

@Injectable()
export class OutreachService {
  constructor(
    private readonly database: DatabaseService,
    private readonly zones: TeamTimeZone,
    private readonly eventService: EventsService,
  ) {}

  async list(actorId: string): Promise<OutreachView<Date>> {
    const db = this.database.db;
    const now = new Date();
    const current = await this.currentSeason(db, now);
    const role = current ? await this.role(db, actorId, current.id, now) : undefined;
    const canManage = isStaff(role);
    const available = db
      .select({
        id: events.id,
        programId: events.outreach_program_id,
        programAllowsSwaps: outreachPrograms.allow_swaps,
        scheduleId: events.outreach_schedule_id,
        isScheduleOverride: events.is_schedule_override,
        heldAt: events.held_at,
        peopleReached: canManage ? events.people_reached : sql<null>`null`,
        impactNotes: canManage ? events.impact_notes : sql<null>`null`,
        seasonId: seasons.id,
        seasonName: seasons.name,
        name: events.name,
        description: events.description,
        location: events.location,
        timeZone: events.time_zone,
        startsAt: events.starts_at,
        endsAt: events.ends_at,
        status: events.status,
        // events_outreach_settings requires a deadline whenever capacity is present.
        capacity: sql<number>`${events.outreach_capacity}`,
        registrationClosesAt: sql`${events.registration_closes_at}`.mapWith(
          events.registration_closes_at,
        ),
        supervisorUserId: events.supervisor_user_id,
        supervisor: sql<string | null>`coalesce(${user.preferredName}, ${user.name})`,
        registeredAt: outreachRegistrations.registered_at,
        withdrawnAt: outreachRegistrations.withdrawn_at,
        attendanceOutcome: outreachRegistrations.attendance_outcome,
        creditedHours,
        registeredCount: sql<number>`(select count(*)::int from outreach_registrations r where r.event_id = ${events.id} and r.withdrawn_at is null)`,
      })
      .from(events)
      .innerJoin(seasons, eq(events.season_id, seasons.id))
      .leftJoin(outreachPrograms, eq(events.outreach_program_id, outreachPrograms.id))
      .leftJoin(user, eq(events.supervisor_user_id, user.id))
      .leftJoin(
        outreachRegistrations,
        and(
          eq(outreachRegistrations.event_id, events.id),
          eq(outreachRegistrations.user_id, actorId),
        ),
      )
      .leftJoin(attendance, eq(outreachRegistrations.attendance_id, attendance.id))
      .where(
        and(
          isNotNull(events.outreach_capacity),
          canManage
            ? undefined
            : or(
                isNotNull(outreachRegistrations.registered_at),
                sql`exists (
                  select 1 from ${outreachSwaps}
                  where ${outreachSwaps.event_id} = ${events.id}
                  and (${outreachSwaps.outgoing_user_id} = ${actorId}
                    or ${outreachSwaps.incoming_user_id} = ${actorId})
                )`,
                current && isStudent(role)
                  ? and(
                      eq(events.season_id, current.id),
                      eq(events.status, 'scheduled'),
                      gt(events.starts_at, now),
                    )
                  : sql`false`,
              ),
        ),
      )
      .orderBy(asc(events.starts_at), asc(events.id));
    const supervisors =
      current && canManage
        ? db
            .select({
              id: user.id,
              name: sql<string>`coalesce(${user.preferredName}, ${user.name})`,
            })
            .from(season_memberships)
            .innerJoin(user, eq(season_memberships.user_id, user.id))
            .where(
              and(
                this.activeMembership(current.id, now),
                sql`${user.banned} IS NOT TRUE`,
                or(
                  eq(season_memberships.role, 'mentor'),
                  eq(season_memberships.role, 'team_admin'),
                ),
              ),
            )
            .orderBy(asc(user.name))
        : [];
    const [opportunities, eligibleSupervisors, swaps] = await Promise.all([
      available,
      supervisors,
      this.listSwaps(db, actorId, current?.id, now),
    ]);
    return {
      seasonId: current?.id ?? null,
      canManage,
      canRegister: isStudent(role),
      opportunities,
      swaps,
      supervisors: eligibleSupervisors,
    };
  }

  async save(actorId: string, input: OpportunityInput, id?: number) {
    return this.transaction(async (tx, now) => {
      const season = await this.requireStaff(tx, actorId, now);
      if (!input || typeof input !== 'object')
        throw new BadRequestException('Opportunity details are required');
      const event = this.eventService.normalizeCreate({
        ...input,
        seasonId: season.id,
        eventType: 'outreach',
        hourCategory: 'outreach',
      });
      const zone = await this.timeZone(tx);
      if (
        event.startsAt <= now ||
        localDateInTimeZone(event.startsAt, zone) < season.starts_on ||
        localDateInTimeZone(event.endsAt, zone) > season.ends_on
      ) {
        throw new BadRequestException(
          'Schedule the opportunity within the current season and in the future',
        );
      }
      if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 10_000) {
        throw new BadRequestException('Capacity must be between 1 and 10,000');
      }
      const deadline = new Date(input.registrationClosesAt);
      if (
        !instant.safeParse(input.registrationClosesAt).success ||
        !Number.isFinite(+deadline) ||
        deadline > event.startsAt
      ) {
        throw new BadRequestException('Registration deadline must be on or before the start time');
      }
      if (
        input.supervisorUserId != null &&
        (typeof input.supervisorUserId !== 'string' ||
          !isStaff(await this.role(tx, input.supervisorUserId, season.id, now)))
      ) {
        throw new BadRequestException('Select an active mentor or Team Admin as supervisor');
      }
      const values = {
        name: event.name,
        description: event.description,
        location: event.location,
        time_zone: input.timeZone === undefined ? undefined : event.timeZone,
        starts_at: event.startsAt,
        ends_at: event.endsAt,
        outreach_capacity: input.capacity,
        registration_closes_at: deadline,
        supervisor_user_id: input.supervisorUserId,
        updated_at: now,
      };
      if (id === undefined) {
        const [created] = await tx
          .insert(events)
          .values({
            ...values,
            supervisor_user_id: input.supervisorUserId ?? null,
            season_id: season.id,
            event_type: 'outreach',
            hour_category: 'outreach',
            created_by: actorId,
          })
          .returning({ id: events.id });
        return created;
      }
      const before = await this.opportunity(tx, id);
      if (
        before.season_id !== season.id ||
        before.status !== 'scheduled' ||
        before.starts_at <= now
      ) {
        throw new ConflictException(
          'Only upcoming opportunities in the current season can be edited',
        );
      }
      if (before.outreach_program_id != null) {
        throw new ConflictException('Edit this session from its outreach program');
      }
      if (input.capacity < (await this.registeredCount(tx, id))) {
        throw new ConflictException('Capacity cannot be lower than the number already registered');
      }
      await tx.update(events).set(values).where(eq(events.id, id));
      return { id };
    });
  }

  async cancel(actorId: string, id: number) {
    return this.transaction(async (tx, now) => {
      const season = await this.requireStaff(tx, actorId, now);
      const event = await this.opportunity(tx, id);
      if (event.season_id !== season.id || event.starts_at <= now) {
        throw new ConflictException(
          'Only upcoming opportunities in the current season can be cancelled',
        );
      }
      await tx
        .update(events)
        .set({
          status: 'cancelled',
          is_schedule_override: event.outreach_schedule_id != null,
          updated_at: now,
        })
        .where(eq(events.id, id));
      return { id };
    });
  }

  register(actorId: string, id: number) {
    return this.changeRegistration(actorId, id, actorId, true, false);
  }

  withdraw(actorId: string, id: number) {
    return this.changeRegistration(actorId, id, actorId, false, false);
  }

  manageParticipant(actorId: string, id: number, userId: string, registered: unknown) {
    if (typeof registered !== 'boolean')
      throw new BadRequestException('Registered must be a boolean');
    return this.changeRegistration(actorId, id, userId, registered, true);
  }

  private async listSwaps(
    tx: Transaction,
    actorId: string,
    seasonId: number | undefined,
    now: Date,
  ) {
    const rows = await tx
      .select({
        id: outreachSwaps.id,
        eventId: outreachSwaps.event_id,
        outgoingId: outreachSwaps.outgoing_user_id,
        outgoingName: sql<string>`coalesce(${outgoingUser.preferredName}, ${outgoingUser.name})`,
        incomingName: sql<string>`coalesce(${incomingUser.preferredName}, ${incomingUser.name})`,
        status: outreachSwaps.status,
        eventStatus: events.status,
        startsAt: events.starts_at,
        seasonId: events.season_id,
      })
      .from(outreachSwaps)
      .innerJoin(events, eq(events.id, outreachSwaps.event_id))
      .innerJoin(outgoingUser, eq(outgoingUser.id, outreachSwaps.outgoing_user_id))
      .innerJoin(incomingUser, eq(incomingUser.id, outreachSwaps.incoming_user_id))
      .where(
        or(
          eq(outreachSwaps.outgoing_user_id, actorId),
          eq(outreachSwaps.incoming_user_id, actorId),
        ),
      )
      .orderBy(desc(outreachSwaps.id));
    return rows.map((row) => {
      const outgoing = row.outgoingId === actorId;
      const expired =
        row.eventStatus !== 'scheduled' || row.startsAt <= now || row.seasonId !== seasonId;
      return {
        id: row.id,
        eventId: row.eventId,
        direction: outgoing ? 'outgoing' : 'incoming',
        otherName: outgoing ? row.incomingName : row.outgoingName,
        status: row.status === 'pending' && expired ? 'expired' : row.status,
      } as const;
    });
  }

  async swapCandidates(
    actorId: string,
    id: number,
  ): Promise<OpportunityPanels<Date>['swap-candidates']> {
    const db = this.database.db;
    const now = new Date();
    const event = await this.requireOpenSwapEvent(db, id, now);
    await this.requireSwapRequester(db, actorId, event, now);
    return this.eligibleStudents(
      db,
      event.season_id,
      now,
      and(
        ne(user.id, actorId),
        notExists(
          db
            .select({ userId: outreachRegistrations.user_id })
            .from(outreachRegistrations)
            .where(
              and(
                eq(outreachRegistrations.event_id, id),
                eq(outreachRegistrations.user_id, user.id),
                or(
                  isNull(outreachRegistrations.withdrawn_at),
                  isNotNull(outreachRegistrations.attendance_id),
                ),
              ),
            ),
        ),
      ),
    );
  }

  requestSwap(actorId: string, id: number, incomingId: unknown) {
    if (typeof incomingId !== 'string' || !incomingId.trim() || incomingId === actorId) {
      throw new BadRequestException('Select a different member as your replacement');
    }
    return this.transaction(async (tx, now) => {
      const event = await this.requireOpenSwapEvent(tx, id, now);
      await this.requireSwapRequester(tx, actorId, event, now);
      await this.requireSwapReplacement(tx, incomingId, event, now);
      // Sending a request is the outgoing participant's explicit consent.
      const [swap] = await tx
        .insert(outreachSwaps)
        .values({
          event_id: id,
          outgoing_user_id: actorId,
          incoming_user_id: incomingId,
          requested_at: now,
        })
        .onConflictDoNothing()
        .returning({ id: outreachSwaps.id });
      if (!swap)
        throw new ConflictException('You already have a pending swap for this opportunity');
      return swap;
    });
  }

  resolveSwap(actorId: string, id: number, swapId: number, action: string) {
    if (action !== 'accept' && action !== 'decline' && action !== 'cancel') {
      throw new BadRequestException('Choose accept, decline, or cancel');
    }
    return this.transaction(async (tx, now) => {
      const [swap] = await tx
        .select()
        .from(outreachSwaps)
        .where(and(eq(outreachSwaps.id, swapId), eq(outreachSwaps.event_id, id)));
      if (!swap) throw new NotFoundException('Swap request not found');
      if (actorId !== (action === 'cancel' ? swap.outgoing_user_id : swap.incoming_user_id)) {
        throw new ForbiddenException('Only the designated participant can take this action');
      }
      if (swap.status !== 'pending') throw new ConflictException('This swap is no longer pending');
      const event = await this.requireOpenSwapEvent(tx, id, now);
      if (action === 'accept') {
        await this.requireSwapRequester(tx, swap.outgoing_user_id, event, now);
        await this.requireSwapReplacement(tx, actorId, event, now);
        await tx
          .update(outreachRegistrations)
          .set({ withdrawn_at: now })
          .where(this.registrationFor(id, swap.outgoing_user_id));
        await this.addRegistration(tx, id, actorId, now, swapId);
      }
      const status = { accept: 'accepted', decline: 'declined', cancel: 'cancelled' } as const;
      await tx
        .update(outreachSwaps)
        .set({ status: status[action], resolved_at: now })
        .where(eq(outreachSwaps.id, swapId));
      return { status: status[action] };
    });
  }

  private async requireOpenSwapEvent(tx: Transaction, id: number, now: Date) {
    const event = await this.opportunity(tx, id);
    const season = await this.currentSeason(tx, now);
    if (event.season_id !== season?.id || event.status !== 'scheduled' || event.starts_at <= now) {
      throw new ConflictException(
        'Swaps are available until an opportunity starts in the current season',
      );
    }
    if (event.outreach_program_id) {
      const [program] = await tx
        .select({ allowSwaps: outreachPrograms.allow_swaps })
        .from(outreachPrograms)
        .where(eq(outreachPrograms.id, event.outreach_program_id));
      if (program?.allowSwaps === false) {
        throw new ConflictException('Volunteer swaps are disabled for this program.');
      }
    }
    return event;
  }

  private async requireSwapRequester(
    tx: Transaction,
    actorId: string,
    event: typeof events.$inferSelect,
    now: Date,
  ) {
    if (!isStudent(await this.role(tx, actorId, event.season_id, now))) {
      throw new ForbiddenException('An active student membership is required');
    }
    const [registration] = await tx
      .select()
      .from(outreachRegistrations)
      .where(this.registrationFor(event.id, actorId));
    if (!registration || registration.withdrawn_at || registration.attendance_id !== null) {
      throw new ConflictException('Only an active registration without attendance can be swapped');
    }
  }

  private async requireSwapReplacement(
    tx: Transaction,
    userId: string,
    event: typeof events.$inferSelect,
    now: Date,
  ) {
    if (!isStudent(await this.role(tx, userId, event.season_id, now))) {
      throw new ForbiddenException('The replacement must have an active student membership');
    }
    const [registration] = await tx
      .select()
      .from(outreachRegistrations)
      .where(this.registrationFor(event.id, userId));
    if (
      registration &&
      (registration.withdrawn_at === null || registration.attendance_id !== null)
    ) {
      throw new ConflictException(
        'The replacement already has a registration or attendance for this opportunity',
      );
    }
  }

  credit(actorId: string, id: number, userId: string, input: CreditInput, correction: boolean) {
    return this.transaction(async (tx, now) => {
      await this.requireStaff(tx, actorId, now);
      const event = await this.opportunity(tx, id);
      return writeOutreachCredit(tx, actorId, userId, event, now, input, correction);
    });
  }

  async eligibleParticipants(
    actorId: string,
    id: number,
  ): Promise<OpportunityPanels<Date>['eligible-participants']> {
    const db = this.database.db;
    const now = new Date();
    const season = await this.requireStaff(db, actorId, now);
    const event = await this.opportunity(db, id);
    if (event.season_id !== season.id || event.starts_at <= now || event.status !== 'scheduled')
      return [];
    return this.eligibleStudents(db, season.id, now);
  }

  eligibleStudents(db: Transaction, seasonId: number, now: Date, filter?: SQL) {
    return db
      .select({ id: user.id, name: sql<string>`coalesce(${user.preferredName}, ${user.name})` })
      .from(season_memberships)
      .innerJoin(user, eq(season_memberships.user_id, user.id))
      .where(
        and(
          this.activeMembership(seasonId, now),
          filter,
          sql`${user.banned} IS NOT TRUE`,
          or(eq(season_memberships.role, 'student'), eq(season_memberships.role, 'student_leader')),
        ),
      )
      .orderBy(asc(user.name), asc(user.id));
  }

  async participants(
    actorId: string,
    id: number,
  ): Promise<OpportunityPanels<Date>['participants']> {
    const db = this.database.db;
    await this.requireStaff(db, actorId, new Date());
    await this.opportunity(db, id);
    return db
      .select({
        userId: user.id,
        name: sql<string>`coalesce(${user.preferredName}, ${user.name})`,
        registeredAt: outreachRegistrations.registered_at,
        withdrawnAt: outreachRegistrations.withdrawn_at,
        attendanceOutcome: outreachRegistrations.attendance_outcome,
        attendanceId: outreachRegistrations.attendance_id,
        checkedInAt: attendance.checked_in_at,
        checkedOutAt: attendance.checked_out_at,
        creditedHours,
      })
      .from(outreachRegistrations)
      .innerJoin(user, eq(outreachRegistrations.user_id, user.id))
      .leftJoin(attendance, eq(outreachRegistrations.attendance_id, attendance.id))
      .where(eq(outreachRegistrations.event_id, id))
      .orderBy(asc(user.name), asc(user.id));
  }

  private changeRegistration(
    actorId: string,
    id: number,
    userId: string,
    registered: boolean,
    managed: boolean,
  ) {
    return this.transaction(async (tx, now) => {
      const season = managed
        ? await this.requireStaff(tx, actorId, now)
        : await this.currentSeason(tx, now);
      const event = await this.opportunity(tx, id);
      if (
        !season ||
        event.season_id !== season.id ||
        (!managed && !isStudent(await this.role(tx, userId, season.id, now)))
      ) {
        throw new ForbiddenException(
          'An active student membership in the opportunity season is required',
        );
      }
      if (event.status !== 'scheduled' || event.starts_at <= now) {
        throw new ConflictException('This opportunity has already started or was cancelled');
      }
      const target = this.registrationFor(id, userId);
      if (!registered) {
        throw new ConflictException(
          'An outreach registration can only be transferred through an accepted swap',
        );
      }
      const [existing] = await tx.select().from(outreachRegistrations).where(target);
      if (existing && existing.withdrawn_at === null) return { registered };
      if (
        (!managed && event.registration_closes_at && event.registration_closes_at <= now) ||
        !isStudent(await this.role(tx, userId, season.id, now))
      ) {
        throw new ForbiddenException('Registration is closed or the member is ineligible');
      }
      if (
        event.outreach_capacity === null ||
        (await this.registeredCount(tx, id)) >= event.outreach_capacity
      ) {
        throw new ConflictException('This opportunity is full');
      }
      await this.addRegistration(tx, id, userId, now);
      return { registered };
    });
  }

  private registrationFor(eventId: number, userId: string) {
    return and(
      eq(outreachRegistrations.event_id, eventId),
      eq(outreachRegistrations.user_id, userId),
    );
  }

  private async addRegistration(
    tx: Transaction,
    eventId: number,
    userId: string,
    now: Date,
    acceptedSwapId?: number,
  ) {
    const source = acceptedSwapId === undefined ? 'individual' : 'swap';
    await tx
      .insert(outreachRegistrations)
      .values({
        event_id: eventId,
        user_id: userId,
        registered_at: now,
        registration_source: source,
      })
      .onConflictDoUpdate({
        target: [outreachRegistrations.event_id, outreachRegistrations.user_id],
        set: {
          registered_at: now,
          withdrawn_at: null,
          membership_id: null,
          registration_source: source,
        },
      });
    await tx
      .update(outreachSwaps)
      .set({ status: 'expired', resolved_at: now })
      .where(
        and(
          eq(outreachSwaps.event_id, eventId),
          eq(outreachSwaps.incoming_user_id, userId),
          eq(outreachSwaps.status, 'pending'),
          acceptedSwapId === undefined ? undefined : ne(outreachSwaps.id, acceptedSwapId),
        ),
      );
  }

  private async registeredCount(tx: Transaction, id: number) {
    const [result] = await tx
      .select({ count: count() })
      .from(outreachRegistrations)
      .where(
        and(eq(outreachRegistrations.event_id, id), isNull(outreachRegistrations.withdrawn_at)),
      );
    return result?.count ?? 0;
  }

  saveReach(actorId: string, id: number, input: unknown) {
    return this.transaction(async (tx, now) => {
      await this.requireStaff(tx, actorId, now);
      const parsed = reachInput.safeParse(input);
      if (!parsed.success)
        throw new BadRequestException('Enter a nonnegative whole number or clear the count');
      const { peopleReached, previous } = parsed.data;
      const [updated] = await tx
        .update(events)
        .set({ people_reached: peopleReached, updated_at: now })
        .where(
          and(
            eq(events.id, id),
            isNotNull(events.outreach_capacity),
            isNull(events.outreach_program_id),
            eq(events.status, 'scheduled'),
            lte(events.ends_at, now),
            previous === null ? isNull(events.people_reached) : eq(events.people_reached, previous),
          ),
        )
        .returning({ peopleReached: events.people_reached });
      if (!updated)
        throw new ConflictException(
          'Only completed standalone events can record reach. Reload to check for changes.',
        );
      return updated;
    });
  }

  async opportunity(tx: Transaction, id: number) {
    const [event] = await tx
      .select()
      .from(events)
      .where(and(eq(events.id, id), isNotNull(events.outreach_capacity)));
    if (!event) throw new NotFoundException('Outreach opportunity not found');
    return event;
  }

  transaction<T>(operation: (tx: Transaction, now: Date) => Promise<T>) {
    return this.database.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtext('basecamp-season-dates'))`);
      await tx.execute(authorizationLock());
      return operation(tx, new Date());
    });
  }

  async requireStaff(tx: Transaction, actorId: string, now: Date) {
    const season = await this.currentSeason(tx, now);
    if (!season || !isStaff(await this.role(tx, actorId, season.id, now))) {
      throw new ForbiddenException('Only active mentors and Team Admins can manage outreach');
    }
    return season;
  }

  async currentSeason(tx: Transaction, now: Date) {
    const date = localDateInTimeZone(now, await this.timeZone(tx));
    const [season] = await tx
      .select()
      .from(seasons)
      .where(and(lte(seasons.starts_on, date), gte(seasons.ends_on, date)))
      .limit(1);
    return season;
  }

  async role(tx: Transaction, userId: string, seasonId: number, now: Date) {
    const [membership] = await tx
      .select({ role: season_memberships.role })
      .from(season_memberships)
      .innerJoin(user, eq(season_memberships.user_id, user.id))
      .where(
        and(
          this.activeMembership(seasonId, now),
          eq(user.id, userId),
          sql`${user.banned} IS NOT TRUE`,
        ),
      )
      .limit(1);
    return membership?.role;
  }

  activeMembership(seasonId: number, now: Date) {
    return and(
      eq(season_memberships.season_id, seasonId),
      eq(season_memberships.state, 'active'),
      lte(season_memberships.joined_at, now),
      lte(season_memberships.started_at, now),
      or(isNull(season_memberships.ended_at), gt(season_memberships.ended_at, now)),
    );
  }

  timeZone(db: Transaction) {
    return this.zones.get(db);
  }
}

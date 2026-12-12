import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, gt, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { err, errAsync, fromThrowable, ok, okAsync, type Result, ResultAsync } from 'neverthrow';

import { AccessService } from '../access/access.service.js';
import { DatabaseService } from '../database/database.service.js';
import { attendance, attendanceAudit, hour_requirements } from '../database/schema/attendance.js';
import { user } from '../database/schema/auth.js';
import { events } from '../database/schema/events.js';
import { season_memberships, seasons } from '../database/schema/seasons.js';
import { RosterService } from '../roster/roster.service.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';
import { FORGOT_SIGNOUT_CREDIT_MS, STALE_SIGNIN_MIN_HOURS_MS } from './attendance.constants.js';
import {
  AttendanceRepository,
  type AttendanceTransaction,
  type AttendanceUpdate,
  getRequirementStatus,
} from './attendance.repository.js';
import type { Attendance } from './attendance.schema.js';
import { AttendanceCodeService } from './attendance-code.service.js';
import { calculateMeetingProgress, calculateRecordedHours } from './attendance-progress.js';

type AttendanceRecord = {
  id: number;
  category: 'meeting' | 'outreach';
  checkedInAt: Date;
  checkedOutAt: Date | null;
  name: string | null;
};

// Count completed sessions only; an open sign-in is shown as in progress.
export function completedHours(record: AttendanceRecord, start: Date, end: Date): number {
  if (!record.checkedOutAt) {
    return 0;
  }

  const milliseconds =
    Math.min(record.checkedOutAt.getTime(), end.getTime()) -
    Math.max(record.checkedInAt.getTime(), start.getTime());

  return Math.max(0, milliseconds / 3_600_000);
}

export type AttendanceOverview = Awaited<ReturnType<AttendanceService['overview']>>;

export type AttendanceLeaderboard = {
  season: { id: number; name: string } | null;
  entries: { rank: number; name: string; hours: number }[];
};

const ATTENDANCE_LEADERBOARD_LIMIT = 5;

function missedCheckoutTime(checkedInAt: string): Date {
  return new Date(new Date(checkedInAt).getTime() + FORGOT_SIGNOUT_CREDIT_MS);
}

function attendanceThroughDate(seasonStart: Date, now: Date) {
  return and(
    lte(attendance.checked_in_at, now),
    or(
      gt(attendance.checked_out_at, seasonStart),
      and(isNull(attendance.checked_out_at), gte(attendance.checked_in_at, seasonStart)),
    ),
  );
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly attendanceRepository: AttendanceRepository,
    private readonly database: DatabaseService,
    private readonly codeService: AttendanceCodeService,
    private readonly access: AccessService,
    private readonly seasonAuthorization: SeasonAuthorizationService,
    private readonly roster: RosterService,
    private readonly config: ConfigService,
  ) {}

  public signInWithCode(discordId: string, code: string): ResultAsync<void, Error> {
    return this.verifyCode(code).andThen(() => this.recordAttendance(discordId, 'meeting', null));
  }

  public signOutWithCode(discordId: string, code: string): ResultAsync<void, Error> {
    // same forgotten signout credit as web checkout, so a stale session earns 1.5 hours
    return this.verifyCode(code).andThen(() =>
      this.updateAttendance(discordId, { checkedOutAt: new Date() }, true),
    );
  }

  public signInForWebUser(userId: string, code: string): ResultAsync<void, Error> {
    const now = new Date();
    return this.verifyCode(code).andThen(() =>
      this.resolveEligibleUserId(userId, now, true).andThen(() =>
        this.recordAttendanceForUserId(userId, 'meeting', null, now),
      ),
    );
  }

  public signOutForWebUser(userId: string, code: string): ResultAsync<void, Error> {
    const now = new Date();
    return this.verifyCode(code).andThen(() =>
      this.resolveEligibleUserId(userId, now, false).andThen(() =>
        this.updateAttendanceForUserId(userId, { checkedOutAt: now }, now, true),
      ),
    );
  }

  private verifyCode(code: string): ResultAsync<void, Error> {
    return ResultAsync.fromPromise(
      this.codeService.verify(code),
      (error) => new Error(String(error)),
    ).andThen((valid) =>
      valid ? okAsync(undefined) : errAsync(new Error('Invalid attendance code')),
    );
  }

  public currentSessionForWebUser(userId: string): ResultAsync<Attendance | null, Error> {
    const now = new Date();
    return this.resolveEligibleUserId(userId, now, false).andThen(() =>
      this.attendanceRepository
        .getLast(userId)
        .map((last) => (last?.checkedOutAt === null ? last : null)),
    );
  }

  public signInForMember(
    actorDiscordId: string,
    targetDiscordId: string,
  ): ResultAsync<void, Error> {
    const now = new Date();
    return this.authorizeAttendanceManager(actorDiscordId).andThen((actorUserId) =>
      this.resolveEligibleMember(targetDiscordId, now, false).andThen((targetUserId) =>
        this.recordAttendanceForUserId(targetUserId, 'meeting', null, now, actorUserId),
      ),
    );
  }

  public signOutForMember(
    actorDiscordId: string,
    targetDiscordId: string,
  ): ResultAsync<void, Error> {
    // A mentor vouches for the member, so their sign-out always records the real time.
    const now = new Date();
    return this.authorizeAttendanceManager(actorDiscordId).andThen((actorUserId) =>
      this.resolveEligibleMember(targetDiscordId, now, false).andThen((targetUserId) =>
        this.updateAttendanceForUserId(
          targetUserId,
          { checkedOutAt: now },
          now,
          false,
          actorUserId,
        ),
      ),
    );
  }

  private authorizeAttendanceManager(actorDiscordId: string): ResultAsync<string, Error> {
    return this.attendanceRepository.getUserIdByDiscordId(actorDiscordId).andThen((actorUserId) =>
      ResultAsync.fromPromise(
        Promise.all([
          this.access.isSuspended(actorUserId),
          this.seasonAuthorization.allows(actorUserId, 'attendance.manage'),
        ]).then(([isSuspended, canManageAttendance]) => {
          if (isSuspended || !canManageAttendance) {
            throw new Error('Not authorized to manage attendance');
          }
          return actorUserId;
        }),
        (error) => (error instanceof Error ? error : new Error(String(error))),
      ),
    );
  }

  public recordAttendance(
    discordId: string,
    category: 'meeting' | 'outreach',
    eventId: number | null,
    checkedInAt: Date = new Date(),
    allowSeasonJoin = true,
  ): ResultAsync<void, Error> {
    return this.resolveEligibleMember(discordId, checkedInAt, allowSeasonJoin).andThen((userId) =>
      this.recordAttendanceForUserId(userId, category, eventId, checkedInAt),
    );
  }

  private recordAttendanceForUserId(
    userId: string,
    category: 'meeting' | 'outreach',
    eventId: number | null,
    checkedInAt: Date,
    actorUserId?: string,
  ): ResultAsync<void, Error> {
    return this.attendanceRepository.withUserTransition(userId, async (tx) => {
      await this.assertEligibleUserId(tx, userId, checkedInAt);
      const last = await this.attendanceRepository.getLastInTransaction(tx, userId);
      if (last?.checkedOutAt === null) {
        const stale = this.isStaleSession(new Date(last.checkedInAt), checkedInAt);
        if (stale.isErr()) throw stale.error;
        if (!stale.value) throw new Error('User is already signed in');
        const credited = await this.attendanceRepository.updateRecordInTransaction(
          tx,
          last.id,
          userId,
          { checkedOutAt: missedCheckoutTime(last.checkedInAt) },
          true,
        );
        if (actorUserId) {
          await this.auditMentorAction(tx, actorUserId, 'stale_session_credited', last, credited);
        }
      }
      const created = await this.attendanceRepository.createRecordInTransaction(tx, {
        userId,
        category,
        eventId,
        checkedInAt,
      });
      if (actorUserId) {
        await this.auditMentorAction(tx, actorUserId, 'mentor_signed_in', null, created);
      }
    });
  }

  public updateAttendance(
    discordId: string,
    updates: AttendanceUpdate,
    applyMissedCheckoutCredit = false,
  ): ResultAsync<void, Error> {
    const now = new Date();
    return this.resolveEligibleMember(discordId, now, false).andThen((userId) =>
      this.updateAttendanceForUserId(userId, updates, now, applyMissedCheckoutCredit),
    );
  }

  private updateAttendanceForUserId(
    userId: string,
    updates: AttendanceUpdate,
    now: Date,
    applyMissedCheckoutCredit = false,
    actorUserId?: string,
  ): ResultAsync<void, Error> {
    return this.attendanceRepository
      .withUserTransition(userId, async (tx) => {
        await this.assertEligibleUserId(tx, userId, now);
        const last = await this.attendanceRepository.getLastInTransaction(tx, userId);
        if (!last) throw new Error('User was not signed out because they have not signed in yet');
        if (updates.checkedOutAt != null && last.checkedOutAt !== null) {
          throw new Error('User is already signed out');
        }
        const closing = updates.checkedOutAt != null;
        let appliedUpdates = updates;
        if (closing && applyMissedCheckoutCredit) {
          const stale = this.isStaleSession(new Date(last.checkedInAt), now);
          if (stale.isErr()) throw stale.error;
          if (stale.value) {
            appliedUpdates = { ...updates, checkedOutAt: missedCheckoutTime(last.checkedInAt) };
          }
        }
        const updated = await this.attendanceRepository.updateRecordInTransaction(
          tx,
          last.id,
          userId,
          appliedUpdates,
          closing,
        );
        if (actorUserId) {
          await this.auditMentorAction(tx, actorUserId, 'mentor_signed_out', last, updated);
        }
      })
      .map(() => undefined);
  }

  private async auditMentorAction(
    tx: AttendanceTransaction,
    actorUserId: string,
    action: 'mentor_signed_in' | 'mentor_signed_out' | 'stale_session_credited',
    before: Attendance | null,
    after: Attendance,
  ): Promise<void> {
    await tx.insert(attendanceAudit).values({
      attendance_id: after.id,
      actor_user_id: actorUserId,
      subject_user_id: after.userId,
      action,
      before,
      after,
      reason: 'Mentor-assisted Discord attendance',
    });
  }

  private resolveEligibleMember(
    discordId: string,
    now: Date,
    allowSeasonJoin: boolean,
  ): ResultAsync<string, Error> {
    return this.attendanceRepository
      .getUserIdByDiscordId(discordId)
      .andThen((userId) => this.resolveEligibleUserId(userId, now, allowSeasonJoin));
  }

  private resolveEligibleUserId(
    userId: string,
    now: Date,
    allowSeasonJoin: boolean,
  ): ResultAsync<string, Error> {
    return ResultAsync.fromPromise(
      (async () => {
        if (await this.access.isSuspended(userId)) throw new Error('Account is suspended');
        const membership = allowSeasonJoin
          ? await this.roster.ensureCurrentMembership(userId, now)
          : await this.roster.getOwnCurrent(userId, now);
        this.assertMembershipEligible(membership, now);
        return userId;
      })(),
      (error) => (error instanceof Error ? error : new Error(String(error))),
    );
  }

  private async assertEligibleUserId(
    tx: AttendanceTransaction,
    userId: string,
    now: Date,
  ): Promise<void> {
    const [account] = await tx
      .select({ banned: user.banned })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (!account || account.banned) throw new Error('Account is suspended');

    const localToday = localDateInTimeZone(now, this.configuredTimeZone());
    const [currentSeason] = await tx
      .select({ id: seasons.id })
      .from(seasons)
      .where(and(lte(seasons.starts_on, localToday), gte(seasons.ends_on, localToday)))
      .orderBy(desc(seasons.starts_on))
      .limit(1);

    if (!currentSeason) throw new Error('No active season membership');

    const [membership] = await tx
      .select()
      .from(season_memberships)
      .where(
        and(
          eq(season_memberships.season_id, currentSeason.id),
          eq(season_memberships.user_id, userId),
        ),
      )
      .limit(1);
    this.assertMembershipEligible(membership, now);
  }

  private configuredTimeZone(): string {
    return this.config.get<string>('BASECAMP_TIME_ZONE') ?? 'UTC';
  }

  private assertMembershipEligible(
    membership: typeof season_memberships.$inferSelect | null | undefined,
    now: Date,
  ): void {
    if (!membership) throw new Error('No active season membership');
    if (membership.state !== 'active' || membership.removed_at !== null) {
      throw new Error('Season membership is removed');
    }
    if (
      membership.started_at > now ||
      membership.joined_at > now ||
      (membership.ended_at !== null && membership.ended_at <= now)
    ) {
      throw new Error('No active season membership');
    }
  }

  private isStaleSession(signInTime: Date, now: Date): Result<boolean, Error> {
    const toEasternYMD = fromThrowable(
      (date: Date) => {
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).formatToParts(date);

        const getPart = (type: 'year' | 'month' | 'day') => {
          const part = parts.find((p) => p.type === type);
          if (part == null) {
            throw new Error(`Missing ${type} in date parts`);
          }
          return Number(part.value);
        };

        return {
          year: getPart('year'),
          month: getPart('month'),
          day: getPart('day'),
        };
      },
      (error) => (error instanceof Error ? error : new Error(String(error))),
    );

    const signInResult = toEasternYMD(signInTime);

    if (signInResult.isErr()) {
      return err(signInResult.error);
    }

    const nowResult = toEasternYMD(now);

    if (nowResult.isErr()) {
      return err(nowResult.error);
    }

    const signInEastern = signInResult.value;
    const nowEastern = nowResult.value;
    const differentDay =
      nowEastern.year !== signInEastern.year ||
      nowEastern.month !== signInEastern.month ||
      nowEastern.day !== signInEastern.day;
    const enoughTimeElapsed = now.getTime() - signInTime.getTime() > STALE_SIGNIN_MIN_HOURS_MS;

    return ok(differentDay && enoughTimeElapsed);
  }

  /** The same season overview the dashboard shows, looked up by Discord account. */
  public getOverviewForDiscordUser(
    discordId: string,
    now: Date = new Date(),
  ): ResultAsync<AttendanceOverview, Error> {
    return this.attendanceRepository.getUserIdByDiscordId(discordId).andThen((userId) =>
      ResultAsync.fromPromise(
        this.access.isSuspended(userId).then((suspended) => {
          if (suspended) throw new Error('Account is suspended');
          return this.overview(userId, now);
        }),
        (error) => (error instanceof Error ? error : new Error(String(error))),
      ),
    );
  }

  /** Attendance rankings contain student data, so only attendance managers may read them. */
  public getLeaderboardForDiscordUser(
    discordId: string,
    now: Date = new Date(),
  ): ResultAsync<AttendanceLeaderboard, Error> {
    return this.authorizeAttendanceManager(discordId).andThen(() =>
      ResultAsync.fromPromise(this.meetingLeaderboard(now), (error) =>
        error instanceof Error ? error : new Error(String(error)),
      ),
    );
  }

  private async meetingLeaderboard(now: Date): Promise<AttendanceLeaderboard> {
    const db = this.database.db;
    const [season] = await db
      .select()
      .from(seasons)
      .where(and(lte(seasons.started_at, now), gte(seasons.ended_at, now)))
      .orderBy(desc(seasons.started_at))
      .limit(1);

    if (!season) return { season: null, entries: [] };

    // Fetch completed meeting records for active, non-suspended students in one query.
    const records = await db
      .select({
        id: attendance.id,
        userId: user.id,
        name: user.name,
        preferredName: user.preferredName,
        category: attendance.category,
        eventId: attendance.event_id,
        status: attendance.status,
        checkedInAt: attendance.checked_in_at,
        checkedOutAt: attendance.checked_out_at,
        eventStatus: events.status,
      })
      .from(attendance)
      .innerJoin(user, eq(attendance.user_id, user.id))
      .innerJoin(season_memberships, eq(season_memberships.user_id, user.id))
      .leftJoin(events, eq(attendance.event_id, events.id))
      .where(
        and(
          eq(season_memberships.season_id, season.id),
          eq(season_memberships.state, 'active'),
          inArray(season_memberships.role, ['student', 'student_leader']),
          lte(season_memberships.started_at, now),
          lte(season_memberships.joined_at, now),
          or(isNull(season_memberships.ended_at), gt(season_memberships.ended_at, now)),
          or(isNull(season_memberships.removed_at), gt(season_memberships.removed_at, now)),
          or(isNull(user.banned), eq(user.banned, false)),
          eq(attendance.category, 'meeting'),
          lte(attendance.checked_in_at, now),
          gt(attendance.checked_out_at, season.started_at),
        ),
      );

    // Keep rankings consistent with member progress: no excused, cancelled or double-counted hours.
    const totals = new Map<string, { name: string; hours: number }>();
    const recordsByUser = new Map<string, typeof records>();
    for (const record of records) {
      const previous = recordsByUser.get(record.userId) ?? [];
      previous.push(record);
      recordsByUser.set(record.userId, previous);
    }
    for (const [userId, memberRecords] of recordsByUser) {
      const hours = calculateRecordedHours(memberRecords, season.started_at, now).meeting;
      if (hours <= 0) continue;

      const previous = totals.get(userId);
      totals.set(userId, {
        name: memberRecords[0].preferredName?.trim() || memberRecords[0].name,
        hours: (previous?.hours ?? 0) + hours,
      });
    }

    const ranked = [...totals.entries()]
      .map(([userId, entry]) => ({ userId, ...entry, hours: Math.round(entry.hours * 100) / 100 }))
      .sort(
        (a, b) =>
          b.hours - a.hours || a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId),
      );

    let rank = 0;
    const entries = ranked.slice(0, ATTENDANCE_LEADERBOARD_LIMIT).map((entry, index) => {
      if (index === 0 || entry.hours !== ranked[index - 1]?.hours) rank = index + 1;
      return { rank, name: entry.name, hours: entry.hours };
    });

    return { season: { id: season.id, name: season.name }, entries };
  }

  private scheduledMeetingEvents(seasonId: number) {
    return this.database.db
      .select({
        id: events.id,
        startsAt: events.starts_at,
        endsAt: events.ends_at,
        required: sql<boolean>`${events.event_type} <> 'extra_meeting'`,
      })
      .from(events)
      .where(
        and(
          eq(events.season_id, seasonId),
          eq(events.hour_category, 'meeting'),
          eq(events.status, 'scheduled'),
        ),
      );
  }

  async memberProgress(actorId: string, now = new Date()) {
    if (!(await this.seasonAuthorization.allows(actorId, 'attendance.manage'))) {
      throw new ForbiddenException('Attendance management access is required');
    }

    const db = this.database.db;
    const [season] = await db
      .select()
      .from(seasons)
      .where(and(lte(seasons.started_at, now), gte(seasons.ended_at, now)))
      .orderBy(desc(seasons.started_at))
      .limit(1);
    if (!season) return [];

    const active = and(
      eq(season_memberships.state, 'active'),
      lte(season_memberships.started_at, now),
      lte(season_memberships.joined_at, now),
      or(isNull(season_memberships.ended_at), gt(season_memberships.ended_at, now)),
      or(isNull(season_memberships.removed_at), gt(season_memberships.removed_at, now)),
    );
    const [members, meetings] = await Promise.all([
      db
        .select({
          id: user.id,
          name: user.name,
          preferredName: user.preferredName,
          role: season_memberships.role,
        })
        .from(season_memberships)
        .innerJoin(user, eq(user.id, season_memberships.user_id))
        .where(
          and(
            active,
            eq(season_memberships.season_id, season.id),
            inArray(season_memberships.role, ['student', 'student_leader']),
            or(isNull(user.banned), eq(user.banned, false)),
          ),
        ),
      this.scheduledMeetingEvents(season.id),
    ]);
    const records = members.length
      ? await db
          .select({
            userId: attendance.user_id,
            checkedInAt: attendance.checked_in_at,
            checkedOutAt: attendance.checked_out_at,
            status: attendance.status,
            category: attendance.category,
            eventId: attendance.event_id,
            eventStatus: events.status,
          })
          .from(attendance)
          .leftJoin(events, eq(events.id, attendance.event_id))
          .where(
            and(
              inArray(
                attendance.user_id,
                members.map((member) => member.id),
              ),
              eq(attendance.category, 'meeting'),
              attendanceThroughDate(season.started_at, now),
            ),
          )
      : [];
    const byUser = new Map<string, typeof records>();
    for (const record of records) {
      if (!record.userId) continue;
      const group = byUser.get(record.userId);
      if (group) group.push(record);
      else byUser.set(record.userId, [record]);
    }
    return members
      .map((member) => {
        const history = byUser.get(member.id) ?? [];
        const earned = calculateRecordedHours(history, season.started_at, now).meeting;
        const { expectedHours } = calculateMeetingProgress(meetings, history, now);
        const leader = member.role === 'student_leader';
        const required = leader ? expectedHours.leadership : expectedHours.member;
        const behind = Math.max(0, Math.round((required - earned) * 100) / 100);
        return {
          id: member.id,
          name: member.preferredName?.trim() || member.name,
          leader,
          earned,
          required,
          behind,
        };
      })
      .sort(
        (a, b) => b.behind - a.behind || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      );
  }

  async overview(userId: string, now = new Date()) {
    const db = this.database.db;
    const [season] = await db
      .select()
      .from(seasons)
      .where(and(lte(seasons.started_at, now), gte(seasons.ended_at, now)))
      .orderBy(desc(seasons.started_at))
      .limit(1);

    if (!season) {
      return {
        season: null,
        hours: { meeting: 0, outreach: 0, total: 0 },
        requirements: null,
        progress: null,
        recentActivity: [],
      };
    }

    const [records, memberships, meetings] = await Promise.all([
      db
        .select({
          id: attendance.id,
          category: attendance.category,
          checkedInAt: attendance.checked_in_at,
          checkedOutAt: attendance.checked_out_at,
          eventId: attendance.event_id,
          status: attendance.status,
          name: events.name,
          eventStatus: events.status,
        })
        .from(attendance)
        .leftJoin(events, eq(attendance.event_id, events.id))
        .where(and(eq(attendance.user_id, userId), attendanceThroughDate(season.started_at, now)))
        .orderBy(desc(attendance.checked_in_at), desc(attendance.id)),
      db
        .select()
        .from(season_memberships)
        .where(
          and(
            eq(season_memberships.user_id, userId),
            eq(season_memberships.season_id, season.id),
            eq(season_memberships.state, 'active'),
            lte(season_memberships.started_at, now),
            or(isNull(season_memberships.ended_at), gt(season_memberships.ended_at, now)),
            lte(season_memberships.joined_at, now),
            or(isNull(season_memberships.removed_at), gt(season_memberships.removed_at, now)),
          ),
        )
        .orderBy(desc(season_memberships.started_at))
        .limit(1),
      this.scheduledMeetingEvents(season.id),
    ]);

    const membership = memberships[0];
    const isStudent = membership?.role === 'student' || membership?.role === 'student_leader';
    const requirementStatus = isStudent && membership ? getRequirementStatus(membership) : null;

    const requirements = requirementStatus
      ? await db
          .select()
          .from(hour_requirements)
          .where(
            and(
              eq(hour_requirements.season_id, season.id),
              eq(hour_requirements.status, requirementStatus),
            ),
          )
      : [];
    const requiredHours = (category: 'meeting' | 'outreach', isLeader: boolean) =>
      requirements.find((row) => row.category === category && row.is_leader === isLeader)
        ?.required_hours ?? null;
    const meetingRequirements = {
      member: requiredHours('meeting', false),
      leadership: requiredHours('meeting', true),
    };
    // Student Leaders are measured against the leadership meeting target.
    const track = membership?.role === 'student_leader' ? 'leadership' : 'member';

    const hours = calculateRecordedHours(records, season.started_at, now);
    const progress = calculateMeetingProgress(meetings, records, now);

    return {
      season: { id: season.id, name: season.name },
      hours,
      requirements: membership
        ? {
            meeting: isStudent ? meetingRequirements[track] : null,
            outreach: isStudent
              ? (requiredHours('outreach', false) ??
                (requirementStatus === 'rookie'
                  ? 50
                  : requirementStatus === 'veteran'
                    ? 100
                    : null))
              : null,
            track,
          }
        : null,
      progress: isStudent
        ? progress
        : { ...progress, expectedHours: { member: null, leadership: null } },
      recentActivity: records.slice(0, 5).map((record) => ({
        id: record.id,
        category: record.category,
        status: record.status,
        name: record.name ?? (record.category === 'meeting' ? 'Team meeting' : 'Outreach event'),
        checkedInAt: record.checkedInAt.toISOString(),
        checkedOutAt: record.checkedOutAt?.toISOString() ?? null,
        hours:
          record.status === 'excused' || record.eventStatus === 'cancelled'
            ? 0
            : completedHours(record, season.started_at, now),
      })),
    };
  }
}

import { randomUUID } from 'node:crypto';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, gte, lte } from 'drizzle-orm';
import { errAsync, okAsync, ResultAsync } from 'neverthrow';
import { AccessService } from '../access/access.service.js';
import { createDiscordMember, type DiscordActor } from '../auth/discord-attendance.js';
import { DatabaseService } from '../database/database.service.js';
import { attendance, attendanceAudit } from '../database/schema/attendance.js';
import { user } from '../database/schema/auth.js';
import { events } from '../database/schema/events.js';
import { season_memberships, seasons } from '../database/schema/seasons.js';
import { TeamTimeZone } from '../database/team-time-zone.js';
import { RosterService } from '../roster/roster.service.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';
import {
  DEFAULT_LEADERBOARD_LIMIT,
  FORGOT_SIGNOUT_CREDIT_MS,
  STALE_SIGNIN_MIN_HOURS_MS,
} from './attendance.constants.js';
import {
  AttendanceRepository,
  type AttendanceTransaction,
  type AttendanceUpdate,
  asError,
  MissingDiscordAccount,
} from './attendance.repository.js';
import type { Attendance } from './attendance.schema.js';
import { AttendanceCodeService } from './attendance-code.service.js';
import { calculateRecordedHours } from './attendance-progress.js';
import { attendanceSeason, groupByUser } from './attendance-queries.js';
import { activeStudent, studentProgress } from './eligibility.js';

export type AttendanceLeaderboard = {
  season: { id: number; name: string } | null;
  entries: { rank: number; name: string; hours: number }[];
};

function missedCheckoutTime(checkedInAt: string): Date {
  return new Date(new Date(checkedInAt).getTime() + FORGOT_SIGNOUT_CREDIT_MS);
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
    private readonly zones: TeamTimeZone,
  ) {}

  public signInWithCode(
    actor: DiscordActor,
    code: string,
  ): ResultAsync<{ created: boolean }, Error> {
    return this.verifyCode(code).andThen(() => {
      const now = new Date();
      return this.attendanceRepository
        .getUserIdByDiscordId(actor.discordId)
        .map((userId) => ({ userId, created: false }))
        .orElse((error) =>
          error instanceof MissingDiscordAccount
            ? okAsync({ userId: randomUUID(), created: true })
            : errAsync(error),
        )
        .andThen(({ userId, created }) => {
          if (!created) {
            return this.resolveEligibleUserId(userId, now, true, actor)
              .andThen(() => this.recordAttendanceForUserId(userId, 'meeting', null, now))
              .map(() => ({ created }));
          }
          return this.attendanceRepository.withUserTransition(userId, async (tx) => {
            await createDiscordMember(tx, userId, actor);
            const membership = await this.roster.ensureCurrentMembership(userId, now, actor, tx);
            this.assertMembershipEligible(membership, now);
            await this.attendanceRepository.createRecordInTransaction(tx, {
              userId,
              category: 'meeting',
              eventId: null,
              checkedInAt: now,
            });
            return { created };
          });
        });
    });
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
        asError,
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
      const zone = await this.zones.get(tx);
      await this.assertEligibleUserId(tx, zone, userId, checkedInAt);
      const last = await this.attendanceRepository.readLast(tx, userId);
      if (last?.checkedOutAt === null) {
        const stale = this.isStaleSession(zone, new Date(last.checkedInAt), checkedInAt);
        if (!stale) throw new Error('User is already signed in');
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
        const zone = await this.zones.get(tx);
        await this.assertEligibleUserId(tx, zone, userId, now);
        const last = await this.attendanceRepository.readLast(tx, userId);
        if (!last) throw new Error('User was not signed out because they have not signed in yet');
        if (updates.checkedOutAt != null && last.checkedOutAt !== null) {
          throw new Error('User is already signed out');
        }
        const closing = updates.checkedOutAt != null;
        let appliedUpdates = updates;
        if (closing && applyMissedCheckoutCredit) {
          const stale = this.isStaleSession(zone, new Date(last.checkedInAt), now);
          if (stale) {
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
    actor?: DiscordActor,
  ): ResultAsync<string, Error> {
    return ResultAsync.fromPromise(
      (async () => {
        if (await this.access.isSuspended(userId)) throw new Error('Account is suspended');
        const membership = allowSeasonJoin
          ? await this.roster.ensureCurrentMembership(userId, now, actor)
          : await this.roster.getOwnCurrent(userId, now);
        this.assertMembershipEligible(membership, now);
        return userId;
      })(),
      asError,
    );
  }

  private async assertEligibleUserId(
    tx: AttendanceTransaction,
    zone: string,
    userId: string,
    now: Date,
  ): Promise<void> {
    const [account] = await tx
      .select({ banned: user.banned })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (!account || account.banned) throw new Error('Account is suspended');

    const localToday = localDateInTimeZone(now, zone);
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

  private isStaleSession(zone: string, signInTime: Date, now: Date) {
    return (
      now.getTime() - signInTime.getTime() > STALE_SIGNIN_MIN_HOURS_MS &&
      localDateInTimeZone(signInTime, zone) !== localDateInTimeZone(now, zone)
    );
  }

  public resolveActiveDiscordUserId(discordId: string): ResultAsync<string, Error> {
    return this.attendanceRepository.getUserIdByDiscordId(discordId).andThen((userId) =>
      ResultAsync.fromPromise(
        this.access.isSuspended(userId).then((suspended) => {
          if (suspended) throw new Error('Account is suspended');
          return userId;
        }),
        asError,
      ),
    );
  }

  /** Attendance rankings contain student data, so only attendance managers may read them. */
  public getLeaderboardForDiscordUser(
    discordId: string,
    now: Date = new Date(),
  ): ResultAsync<AttendanceLeaderboard, Error> {
    return this.authorizeAttendanceManager(discordId).andThen(() =>
      ResultAsync.fromPromise(this.meetingLeaderboard(now), asError),
    );
  }

  private async meetingLeaderboard(now: Date): Promise<AttendanceLeaderboard> {
    const db = this.database.db;
    const season = await attendanceSeason(db, now);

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
          activeStudent(season.id, now),
          eq(attendance.category, 'meeting'),
          lte(attendance.checked_in_at, now),
          gt(attendance.checked_out_at, season.started_at),
        ),
      );

    // Keep rankings consistent with member progress: no excused, cancelled or double-counted hours.
    const ranked = [...groupByUser(records)]
      .map(([userId, rows]) => ({
        userId,
        name: rows[0].preferredName?.trim() || rows[0].name,
        hours: calculateRecordedHours(rows, season.started_at, now).meeting,
      }))
      .filter(({ hours }) => hours > 0)
      .sort(
        (a, b) =>
          b.hours - a.hours || a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId),
      );

    let rank = 0;
    const entries = ranked.slice(0, DEFAULT_LEADERBOARD_LIMIT).map((entry, index) => {
      if (index === 0 || entry.hours !== ranked[index - 1]?.hours) rank = index + 1;
      return { rank, name: entry.name, hours: entry.hours };
    });

    return { season: { id: season.id, name: season.name }, entries };
  }

  async memberProgress(actorId: string, now = new Date()) {
    const access = await this.seasonAuthorization.accessFor(actorId);
    if (!access.has('attendance.manage')) {
      throw new ForbiddenException('Attendance management access is required');
    }

    const db = this.database.db;
    const season = await attendanceSeason(db, now);
    if (!season) return [];

    const students = await studentProgress(db, season, now);
    return students
      .map(({ member, hours, progress, track, eligibility }) => {
        const earned = hours.meeting;
        const leader = member.role === 'student_leader';
        const required = progress.expectedHours[track] ?? 0;
        const behind = progress.remainingSeconds / 3600;
        return {
          id: member.id,
          name: member.preferredName?.trim() || member.name,
          leader,
          earned,
          required,
          behind,
          eligibility:
            access.has('team.manage') && eligibility
              ? {
                  ...eligibility,
                  noMeetings: progress.completedMeetings === progress.excusedMeetings,
                }
              : undefined,
        };
      })
      .sort(
        (a, b) => b.behind - a.behind || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      );
  }
}

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { AccessService } from '../access/access.service.js';
import { authorizationLock } from '../access/authorization-lock.js';
import { LinkedDiscordAdmissionService } from '../auth/linked-discord-admission.service.js';
import { type AppDatabase, DatabaseService } from '../database/database.service.js';
import { account, user } from '../database/schema/auth.js';
import type { SeasonRole, StudentExperience } from '../database/schema/enums.js';
import { rosterAudit, season_memberships, seasons } from '../database/schema/index.js';
import { ensureSeasonMembership } from '../seasons/ensure-season-membership.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';

export interface RosterSeason {
  id: number;
  name: string;
  startsOn: string;
  endsOn: string;
  readOnly?: boolean;
}

export interface RosterMember {
  id: number;
  userId: string;
  name: string;
  preferredName: string | null;
  linkedProviders?: string[];
  image: string | null;
  role: string;
  studentExperience: string | null;
  leadershipAtStart: boolean;
  state: string;
  suspended: boolean | null;
  joinedAt: Date;
  removedAt: Date | null;
}

interface RosterOptions {
  includeRemoved: boolean;
  includeLinkedProviders: boolean;
}

export interface MembershipCorrection {
  role: SeasonRole;
  studentExperience?: StudentExperience | null;
  leadershipAtStart?: boolean;
}

type RosterTransaction = Pick<AppDatabase, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

@Injectable()
export class RosterService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService,
    private readonly admission: LinkedDiscordAdmissionService,
    private readonly access: AccessService,
  ) {}

  async profile(userId: string) {
    const [profile] = await this.database.db
      .select({
        name: user.name,
        preferredName: user.preferredName,
        firstName: user.firstName,
        lastName: user.lastName,
      })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    return profile ?? null;
  }

  async setPreferredName(userId: string, first: unknown, last: unknown) {
    const clean = (value: unknown) =>
      typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
    const firstName = clean(first);
    const lastName = clean(last);
    if (!firstName || !lastName) {
      throw new BadRequestException('Enter both your first and last name.');
    }
    const preferredName = `${firstName} ${lastName}`;
    if (preferredName.length > 80) {
      throw new BadRequestException('Use 80 characters or fewer for your full name.');
    }
    const [updated] = await this.database.db
      .update(user)
      .set({ firstName, lastName, preferredName })
      .where(eq(user.id, userId))
      .returning({
        name: user.name,
        preferredName: user.preferredName,
        firstName: user.firstName,
        lastName: user.lastName,
      });
    return updated ?? null;
  }

  async ensureCurrentMembership(userId: string, now: Date) {
    return ensureSeasonMembership(this.database.db, this.admission, userId, now, this.timeZone());
  }

  async getOwnCurrent(userId: string, now: Date) {
    const localToday = localDateInTimeZone(now, this.timeZone());
    const currentSeasons = await this.database.db
      .select({ id: seasons.id })
      .from(seasons)
      .where(and(lte(seasons.starts_on, localToday), gte(seasons.ends_on, localToday)))
      .limit(1);
    const currentSeasonId = currentSeasons[0]?.id;
    if (currentSeasonId === undefined) return null;

    const memberships = await this.database.db
      .select()
      .from(season_memberships)
      .where(
        and(
          eq(season_memberships.season_id, currentSeasonId),
          eq(season_memberships.user_id, userId),
        ),
      )
      .limit(1);
    return memberships[0] ?? null;
  }

  async currentRoster(options: RosterOptions, now = new Date()) {
    const localToday = localDateInTimeZone(now, this.timeZone());
    const currentSeasons = await this.database.db
      .select({
        id: seasons.id,
        name: seasons.name,
        startsOn: seasons.starts_on,
        endsOn: seasons.ends_on,
      })
      .from(seasons)
      .where(and(lte(seasons.starts_on, localToday), gte(seasons.ends_on, localToday)))
      .limit(1);
    const season = currentSeasons[0] ?? null;
    if (!season) return { season: null, members: [] as RosterMember[] };
    const members = await this.membersForSeason(season.id, options);
    return { season, members };
  }

  async seasonRoster(seasonId: number, options: RosterOptions, now = new Date()) {
    const [season] = await this.database.db
      .select({
        id: seasons.id,
        name: seasons.name,
        startsOn: seasons.starts_on,
        endsOn: seasons.ends_on,
      })
      .from(seasons)
      .where(eq(seasons.id, seasonId))
      .limit(1);
    if (!season) throw new NotFoundException('Season not found');
    const localToday = localDateInTimeZone(now, this.timeZone());
    if (season.endsOn >= localToday)
      throw new BadRequestException('Only past seasons are available here');
    const members = await this.membersForSeason(seasonId, options);
    return { season: { ...season, readOnly: true }, members };
  }

  async listSeasons(now = new Date()): Promise<RosterSeason[]> {
    const rows = await this.database.db
      .select({
        id: seasons.id,
        name: seasons.name,
        startsOn: seasons.starts_on,
        endsOn: seasons.ends_on,
      })
      .from(seasons)
      .orderBy(desc(seasons.starts_on));
    const localToday = localDateInTimeZone(now, this.timeZone());
    return rows.map((season) => ({ ...season, readOnly: season.endsOn < localToday }));
  }

  async updateCurrentMember(
    membershipId: number,
    input: MembershipCorrection,
    actorId: string,
    now = new Date(),
  ) {
    this.validateCorrection(input);
    const localToday = localDateInTimeZone(now, this.timeZone());
    return this.database.db.transaction(async (tx) => {
      await tx.execute(authorizationLock());
      await this.access.assertTeamAdmin(tx, actorId, now);
      const [season] = await tx
        .select({ id: seasons.id })
        .from(seasons)
        .where(and(lte(seasons.starts_on, localToday), gte(seasons.ends_on, localToday)))
        .limit(1);
      if (!season) throw new NotFoundException('There is no current season');
      return this.correctMember(tx, season.id, membershipId, input, actorId, now);
    });
  }

  async updateSeasonMember(
    seasonId: number,
    membershipId: number,
    input: MembershipCorrection,
    actorId: string,
    now = new Date(),
  ) {
    this.validateCorrection(input);
    if (input.leadershipAtStart !== undefined) {
      throw new BadRequestException(
        'Only the current season allows leadership classification corrections',
      );
    }
    const localToday = localDateInTimeZone(now, this.timeZone());
    return this.database.db.transaction(async (tx) => {
      await tx.execute(authorizationLock());
      await this.access.assertTeamAdmin(tx, actorId, now);
      const [season] = await tx
        .select({ id: seasons.id, endsOn: seasons.ends_on })
        .from(seasons)
        .where(eq(seasons.id, seasonId))
        .limit(1);
      if (!season) throw new NotFoundException('Season not found');
      if (season.endsOn >= localToday) {
        throw new BadRequestException('Past-season corrections require a past season');
      }
      return this.correctMember(tx, season.id, membershipId, input, actorId, now);
    });
  }

  async removeCurrentMember(
    membershipId: number,
    actorId: string,
    reason?: string,
    now = new Date(),
  ) {
    const localToday = localDateInTimeZone(now, this.timeZone());
    return this.database.db.transaction(async (tx) => {
      await tx.execute(authorizationLock());
      await this.access.assertTeamAdmin(tx, actorId, now);
      const [season] = await tx
        .select({ id: seasons.id })
        .from(seasons)
        .where(and(lte(seasons.starts_on, localToday), gte(seasons.ends_on, localToday)))
        .limit(1);
      if (!season) throw new NotFoundException('There is no current season');
      const [before] = await tx
        .select()
        .from(season_memberships)
        .where(
          and(eq(season_memberships.id, membershipId), eq(season_memberships.season_id, season.id)),
        )
        .limit(1);
      if (!before) throw new NotFoundException('Season member not found');
      if (before.state === 'removed') return before;

      const [removed] = await tx
        .update(season_memberships)
        .set({ state: 'removed', removed_at: now, ended_at: now })
        .where(eq(season_memberships.id, membershipId))
        .returning();
      if (before.role === 'team_admin') await this.access.assertEffectiveAdminRemains(tx, now);
      await tx.insert(rosterAudit).values({
        actor_user_id: actorId,
        subject_user_id: before.user_id,
        season_id: season.id,
        action: 'membership_removed',
        before: this.assignmentSnapshot(before),
        after: this.assignmentSnapshot(removed),
        reason: reason?.trim() || null,
      });
      return removed;
    });
  }

  async restoreCurrentMember(membershipId: number, actorId: string, now = new Date()) {
    const localToday = localDateInTimeZone(now, this.timeZone());
    return this.database.db.transaction(async (tx) => {
      await tx.execute(authorizationLock());
      await this.access.assertTeamAdmin(tx, actorId, now);
      const [season] = await tx
        .select({ id: seasons.id })
        .from(seasons)
        .where(and(lte(seasons.starts_on, localToday), gte(seasons.ends_on, localToday)))
        .limit(1);
      if (!season) throw new NotFoundException('There is no current season');
      const [before] = await tx
        .select()
        .from(season_memberships)
        .where(
          and(eq(season_memberships.id, membershipId), eq(season_memberships.season_id, season.id)),
        )
        .limit(1);
      if (!before) throw new NotFoundException('Season member not found');
      if (before.state === 'active') return before;

      const [restored] = await tx
        .update(season_memberships)
        .set({ state: 'active', removed_at: null, ended_at: null })
        .where(eq(season_memberships.id, membershipId))
        .returning();
      await tx.insert(rosterAudit).values({
        actor_user_id: actorId,
        subject_user_id: before.user_id,
        season_id: season.id,
        action: 'membership_restored',
        before: this.assignmentSnapshot(before),
        after: this.assignmentSnapshot(restored),
      });
      return restored;
    });
  }

  private async correctMember(
    tx: RosterTransaction,
    seasonId: number,
    membershipId: number,
    input: MembershipCorrection,
    actorId: string,
    now: Date,
  ) {
    const assignment = this.validateCorrection(input);
    const [before] = await tx
      .select()
      .from(season_memberships)
      .where(
        and(eq(season_memberships.id, membershipId), eq(season_memberships.season_id, seasonId)),
      )
      .limit(1);
    if (!before) throw new NotFoundException('Season member not found');
    if (before.state === 'removed') {
      throw new BadRequestException('Restore this member before correcting their assignment');
    }
    const [updated] = await tx
      .update(season_memberships)
      .set({
        role: assignment.role,
        student_experience: assignment.studentExperience,
        ...(input.leadershipAtStart === undefined
          ? {}
          : { leadership_at_start: input.leadershipAtStart }),
      })
      .where(eq(season_memberships.id, membershipId))
      .returning();
    if (before.role === 'team_admin' && assignment.role !== 'team_admin') {
      await this.access.assertEffectiveAdminRemains(tx, now);
    }
    await tx.insert(rosterAudit).values({
      actor_user_id: actorId,
      subject_user_id: before.user_id,
      season_id: seasonId,
      action: 'membership_updated',
      before: this.assignmentSnapshot(before),
      after: this.assignmentSnapshot(updated),
    });
    return updated;
  }

  private validateCorrection(input: MembershipCorrection): {
    role: SeasonRole;
    studentExperience: StudentExperience | null;
  } {
    const roles: SeasonRole[] = ['team_admin', 'mentor', 'student_leader', 'student'];
    if (!input || !roles.includes(input.role)) {
      throw new BadRequestException('Choose a valid season role');
    }
    if (
      input.leadershipAtStart !== undefined &&
      (typeof input.leadershipAtStart !== 'boolean' ||
        (input.role !== 'student' && input.role !== 'student_leader'))
    ) {
      throw new BadRequestException(
        'Starting leadership must be a boolean for a student assignment',
      );
    }
    if (input.role === 'student' || input.role === 'student_leader') {
      if (input.studentExperience !== 'rookie' && input.studentExperience !== 'veteran') {
        throw new BadRequestException('Student roles require Rookie or Veteran experience');
      }
      return { role: input.role, studentExperience: input.studentExperience };
    }
    if (input.studentExperience != null) {
      throw new BadRequestException('Mentors and Team Admins do not have student experience');
    }
    return { role: input.role, studentExperience: null };
  }

  private assignmentSnapshot(membership: typeof season_memberships.$inferSelect | undefined) {
    if (!membership) return null;
    return {
      role: membership.role,
      studentExperience: membership.student_experience,
      leadershipAtStart: membership.leadership_at_start,
      state: membership.state,
      removedAt: membership.removed_at,
    };
  }

  private async membersForSeason(
    seasonId: number,
    { includeRemoved, includeLinkedProviders }: RosterOptions,
  ): Promise<RosterMember[]> {
    const conditions = [eq(season_memberships.season_id, seasonId)];
    if (!includeRemoved) conditions.push(eq(season_memberships.state, 'active'));
    return this.database.db
      .select({
        id: season_memberships.id,
        userId: season_memberships.user_id,
        name: user.name,
        preferredName: user.preferredName,
        image: user.image,
        // Keep one row per membership, even for users with several linked identities.
        // Local password credentials are not external connections.
        ...(includeLinkedProviders && {
          linkedProviders: sql<string[]>`array(
            select distinct ${account.providerId}
            from ${account}
            where ${account.userId} = ${user.id}
              and ${account.providerId} <> 'credential'
            order by ${account.providerId}
          )`,
        }),
        role: season_memberships.role,
        studentExperience: season_memberships.student_experience,
        leadershipAtStart: season_memberships.leadership_at_start,
        state: season_memberships.state,
        suspended: user.banned,
        joinedAt: season_memberships.joined_at,
        removedAt: season_memberships.removed_at,
      })
      .from(season_memberships)
      .innerJoin(user, eq(season_memberships.user_id, user.id))
      .where(and(...conditions))
      .orderBy(user.name);
  }

  private timeZone(): string {
    return this.config.get<string>('BASECAMP_TIME_ZONE') ?? 'UTC';
  }
}

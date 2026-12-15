import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  MemberProfile,
  MembershipCorrection,
  RosterMember,
  RosterSeason,
} from '@repo/contracts/roster';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { AccessService } from '../access/access.service.js';
import { authorizationLock } from '../access/authorization-lock.js';
import type { DiscordActor } from '../auth/discord-attendance.js';
import { discordSeasonAdmission } from '../auth/discord-season-admission.js';
import { LinkedDiscordAdmissionService } from '../auth/linked-discord-admission.service.js';
import { teamSeasonAdmission } from '../auth/team-admission.js';
import { type AppDatabase, DatabaseService } from '../database/database.service.js';
import { account, user } from '../database/schema/auth.js';
import { seasonRole } from '../database/schema/enums.js';
import { rosterAudit, season_memberships, seasons } from '../database/schema/index.js';
import { TeamTimeZone } from '../database/team-time-zone.js';
import { ensureSeasonMembership } from '../seasons/ensure-season-membership.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';

const seasonColumns = {
  id: seasons.id,
  name: seasons.name,
  startsOn: seasons.starts_on,
  endsOn: seasons.ends_on,
};

const profileColumns = {
  name: user.name,
  preferredName: user.preferredName,
  firstName: user.firstName,
  lastName: user.lastName,
};

function currentSeason(today: string) {
  return and(lte(seasons.starts_on, today), gte(seasons.ends_on, today));
}

interface RosterOptions {
  includeRemoved: boolean;
  includeLinkedProviders: boolean;
}

type MemberChange =
  | { action: 'membership_updated'; input: MembershipCorrection; seasonId?: number }
  | { action: 'membership_removed'; reason?: string }
  | { action: 'membership_restored' };

@Injectable()
export class RosterService {
  constructor(
    private readonly database: DatabaseService,
    private readonly zones: TeamTimeZone,
    private readonly admission: LinkedDiscordAdmissionService,
    private readonly access: AccessService,
  ) {}

  async profile(userId: string): Promise<MemberProfile | null> {
    const [profile] = await this.database.db
      .select(profileColumns)
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    return profile ?? null;
  }

  async setPreferredName(
    userId: string,
    first: unknown,
    last: unknown,
  ): Promise<MemberProfile | null> {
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
      .returning(profileColumns);
    return updated ?? null;
  }

  async ensureCurrentMembership(
    userId: string,
    now: Date,
    actor?: DiscordActor,
    db: Pick<AppDatabase, 'select' | 'transaction'> = this.database.db,
  ) {
    const guildAdmission = discordSeasonAdmission(db, {
      verifyLinked: async (id, discordId, guildId) => {
        // A fresh Discord interaction can prove membership even before the first OAuth login.
        if (actor?.discordId === discordId && actor.guildId === guildId) return 'allowed';
        return this.admission.verifyLinked(id, discordId, guildId);
      },
    });
    return ensureSeasonMembership(
      db,
      teamSeasonAdmission(db, guildAdmission),
      userId,
      now,
      await this.zones.get(db),
    );
  }

  async getOwnCurrent(userId: string, now: Date) {
    const localToday = localDateInTimeZone(now, await this.zones.get(this.database.db));
    const currentSeasonId = this.database.db
      .select({ id: seasons.id })
      .from(seasons)
      .where(currentSeason(localToday))
      .limit(1);

    const [membership] = await this.database.db
      .select()
      .from(season_memberships)
      .where(
        and(
          eq(season_memberships.season_id, currentSeasonId),
          eq(season_memberships.user_id, userId),
        ),
      )
      .limit(1);
    return membership ?? null;
  }

  async currentRoster(options: RosterOptions, now = new Date()) {
    const localToday = localDateInTimeZone(now, await this.zones.get(this.database.db));
    const currentSeasons = await this.database.db
      .select(seasonColumns)
      .from(seasons)
      .where(currentSeason(localToday))
      .limit(1);
    const season = currentSeasons[0] ?? null;
    if (!season) return { season: null, members: [] as RosterMember<Date>[] };
    const members = await this.membersForSeason(season.id, options);
    return { season, members };
  }

  async seasonRoster(seasonId: number, options: RosterOptions, now = new Date()) {
    const [season] = await this.database.db
      .select(seasonColumns)
      .from(seasons)
      .where(eq(seasons.id, seasonId))
      .limit(1);
    if (!season) throw new NotFoundException('Season not found');
    const localToday = localDateInTimeZone(now, await this.zones.get(this.database.db));
    if (season.endsOn >= localToday)
      throw new BadRequestException('Only past seasons are available here');
    const members = await this.membersForSeason(seasonId, options);
    return { season: { ...season, readOnly: true }, members };
  }

  async listSeasons(now = new Date()): Promise<RosterSeason[]> {
    const rows = await this.database.db
      .select(seasonColumns)
      .from(seasons)
      .orderBy(desc(seasons.starts_on));
    const localToday = localDateInTimeZone(now, await this.zones.get(this.database.db));
    return rows.map((season) => ({ ...season, readOnly: season.endsOn < localToday }));
  }

  async updateCurrentMember(
    membershipId: number,
    input: MembershipCorrection,
    actorId: string,
    now = new Date(),
  ) {
    return this.changeMember(membershipId, actorId, now, { action: 'membership_updated', input });
  }

  async updateSeasonMember(
    seasonId: number,
    membershipId: number,
    input: MembershipCorrection,
    actorId: string,
    now = new Date(),
  ) {
    return this.changeMember(membershipId, actorId, now, {
      action: 'membership_updated',
      input,
      seasonId,
    });
  }

  async removeCurrentMember(
    membershipId: number,
    actorId: string,
    reason?: string,
    now = new Date(),
  ) {
    if (reason != null && typeof reason !== 'string')
      throw new BadRequestException('Invalid removal reason');
    return this.changeMember(membershipId, actorId, now, { action: 'membership_removed', reason });
  }

  async restoreCurrentMember(membershipId: number, actorId: string, now = new Date()) {
    return this.changeMember(membershipId, actorId, now, { action: 'membership_restored' });
  }

  private async changeMember(
    membershipId: number,
    actorId: string,
    now: Date,
    change: MemberChange,
  ) {
    const seasonId = change.action === 'membership_updated' ? change.seasonId : undefined;
    const localToday = localDateInTimeZone(now, await this.zones.get(this.database.db));
    const removedAt = change.action === 'membership_removed' ? now : null;
    const patch =
      change.action === 'membership_updated'
        ? this.assignmentPatch(change.input, seasonId !== undefined)
        : {
            state: removedAt ? ('removed' as const) : ('active' as const),
            removed_at: removedAt,
            ended_at: removedAt,
          };

    return this.database.db.transaction(async (tx) => {
      await tx.execute(authorizationLock());
      await this.access.assertTeamAdmin(tx, actorId, now);
      const [season] = await tx
        .select({ id: seasons.id, endsOn: seasons.ends_on })
        .from(seasons)
        .where(seasonId === undefined ? currentSeason(localToday) : eq(seasons.id, seasonId))
        .limit(1);
      if (!season)
        throw new NotFoundException(
          seasonId === undefined ? 'There is no current season' : 'Season not found',
        );
      if (seasonId !== undefined && season.endsOn >= localToday) {
        throw new BadRequestException('Past-season corrections require a past season');
      }
      const [before] = await tx
        .select()
        .from(season_memberships)
        .where(
          and(eq(season_memberships.id, membershipId), eq(season_memberships.season_id, season.id)),
        )
        .limit(1);
      if (!before) throw new NotFoundException('Season member not found');
      if ('state' in patch) {
        if (patch.state === before.state) return before;
      } else if (before.state === 'removed') {
        throw new BadRequestException('Restore this member before correcting their assignment');
      }

      const [updated] = await tx
        .update(season_memberships)
        .set(patch)
        .where(eq(season_memberships.id, membershipId))
        .returning();
      if (
        before.role === 'team_admin' &&
        (change.action === 'membership_removed' || ('role' in patch && patch.role !== 'team_admin'))
      ) {
        await this.access.assertEffectiveAdminRemains(tx, now);
      }
      await tx.insert(rosterAudit).values({
        actor_user_id: actorId,
        subject_user_id: before.user_id,
        season_id: season.id,
        action: change.action,
        before: this.assignmentSnapshot(before),
        after: this.assignmentSnapshot(updated),
        reason: change.action === 'membership_removed' ? change.reason?.trim() || null : null,
      });
      return updated;
    });
  }

  private assignmentPatch(input: MembershipCorrection, historical: boolean) {
    if (!input || !seasonRole.enumValues.includes(input.role)) {
      throw new BadRequestException('Choose a valid season role');
    }
    const { role, studentExperience, leadershipAtStart } = input;
    const student = role === 'student' || role === 'student_leader';
    if (leadershipAtStart !== undefined) {
      if (typeof leadershipAtStart !== 'boolean' || !student) {
        throw new BadRequestException(
          'Starting leadership must be a boolean for a student assignment',
        );
      }
      if (historical) {
        throw new BadRequestException(
          'Only the current season allows leadership classification corrections',
        );
      }
    }
    if (student) {
      if (studentExperience !== 'rookie' && studentExperience !== 'veteran') {
        throw new BadRequestException('Student roles require Rookie or Veteran experience');
      }
    } else if (studentExperience != null) {
      throw new BadRequestException('Mentors and Team Admins do not have student experience');
    }
    return {
      role,
      student_experience: studentExperience ?? null,
      ...(leadershipAtStart === undefined ? {} : { leadership_at_start: leadershipAtStart }),
    };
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
  ): Promise<RosterMember<Date>[]> {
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
}

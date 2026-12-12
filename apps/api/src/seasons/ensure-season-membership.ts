import {
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, desc, eq, gte, lt, lte, sql } from 'drizzle-orm';
import type { LinkedDiscordAdmissionService } from '../auth/linked-discord-admission.service.js';
import type { AppDatabase } from '../database/database.service.js';
import { account, user } from '../database/schema/auth.js';
import { rosterAudit, season_memberships, seasons } from '../database/schema/index.js';
import { deriveAssignment } from './assignment.js';
import { localDateInTimeZone } from './season-timezone.js';

function findCurrentSeason(database: Pick<AppDatabase, 'select'>, localToday: string) {
  return database
    .select({ id: seasons.id, startsOn: seasons.starts_on })
    .from(seasons)
    .where(and(lte(seasons.starts_on, localToday), gte(seasons.ends_on, localToday)))
    .limit(1);
}

function findMembership(database: Pick<AppDatabase, 'select'>, userId: string, seasonId: number) {
  return database
    .select()
    .from(season_memberships)
    .where(and(eq(season_memberships.season_id, seasonId), eq(season_memberships.user_id, userId)))
    .limit(1);
}

function findLinkedIdentity(database: Pick<AppDatabase, 'select'>, userId: string) {
  return database
    .select({ discordId: account.accountId })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'discord')))
    .limit(1);
}

export async function ensureSeasonMembership(
  database: AppDatabase,
  linkedAdmission: Pick<LinkedDiscordAdmissionService, 'verifyLinked'>,
  userId: string,
  now: Date,
  timeZone: string,
) {
  const localToday = localDateInTimeZone(now, timeZone);
  const [season] = await findCurrentSeason(database, localToday);
  if (!season) return null;

  const [member] = await database
    .select({ banned: user.banned })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  if (!member || member.banned) throw new UnauthorizedException();

  const [existing] = await findMembership(database, userId, season.id);
  if (existing) return existing;

  // Token refresh may use another database connection. Verify before taking transaction locks.
  const [identity] = await findLinkedIdentity(database, userId);
  if (!identity)
    throw new ForbiddenException('A linked Discord identity is required to join the roster');

  const admission = await linkedAdmission.verifyLinked(userId, identity.discordId);
  if (admission === 'denied') {
    throw new ForbiddenException(
      'Discord server membership is required to join the current roster',
    );
  }
  if (admission === 'unavailable') {
    throw new ServiceUnavailableException(
      'Discord membership could not be verified. Reconnect Discord and grant membership access, then try again',
    );
  }

  return database.transaction(async (tx) => {
    // Keep season dates stable until the membership and its audit row commit.
    await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtext('basecamp-season-dates'))`);
    const [currentSeason] = await findCurrentSeason(tx, localToday);
    if (!currentSeason) return null;

    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`${userId}:${currentSeason.id}`}))`,
    );
    const [currentMember] = await tx
      .select({ banned: user.banned })
      .from(user)
      .where(eq(user.id, userId))
      .for('share')
      .limit(1);
    if (!currentMember || currentMember.banned) throw new UnauthorizedException();

    const [currentMembership] = await findMembership(tx, userId, currentSeason.id);
    if (currentMembership) return currentMembership;

    const [currentIdentity] = await findLinkedIdentity(tx, userId);
    if (currentIdentity?.discordId !== identity.discordId) {
      throw new ForbiddenException('A linked Discord identity is required to join the roster');
    }

    const precedingSeasons = await tx
      .select({ id: seasons.id })
      .from(seasons)
      .where(lt(seasons.ends_on, currentSeason.startsOn))
      .orderBy(desc(seasons.starts_on))
      .limit(1);
    const immediatelyPreviousSeasonId = precedingSeasons[0]?.id;
    const priorMemberships = await tx
      .select({
        seasonId: season_memberships.season_id,
        role: season_memberships.role,
        studentExperience: season_memberships.student_experience,
        state: season_memberships.state,
      })
      .from(season_memberships)
      .innerJoin(seasons, eq(season_memberships.season_id, seasons.id))
      .where(
        and(eq(season_memberships.user_id, userId), lt(seasons.starts_on, currentSeason.startsOn)),
      )
      .orderBy(desc(seasons.starts_on))
      .limit(1);
    const prior = priorMemberships[0];
    const assignment = deriveAssignment(
      prior
        ? {
            role: prior.role,
            studentExperience: prior.studentExperience,
            state: prior.state,
            immediatelyPrevious: prior.seasonId === immediatelyPreviousSeasonId,
          }
        : null,
    );
    const joinedAt = new Date(now);
    const inserted = await tx
      .insert(season_memberships)
      .values({
        season_id: currentSeason.id,
        user_id: userId,
        role: assignment.role,
        student_experience: assignment.studentExperience,
        leadership_at_start: assignment.role === 'student_leader',
        state: 'active',
        joined_at: joinedAt,
        started_at: joinedAt,
        ended_at: null,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted[0]) {
      await tx.insert(rosterAudit).values({
        actor_user_id: userId,
        subject_user_id: userId,
        season_id: currentSeason.id,
        action: 'member_joined',
        before: null,
        after: {
          role: assignment.role,
          studentExperience: assignment.studentExperience,
          state: 'active',
        },
      });
      return inserted[0];
    }

    const [afterConflict] = await findMembership(tx, userId, currentSeason.id);
    if (afterConflict) return afterConflict;
    throw new ConflictException('Season membership could not be created');
  });
}

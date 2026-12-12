import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { and, eq, gt, sql } from 'drizzle-orm';
import { authorizationLock } from '../access/authorization-lock.js';
import type { AppDatabase } from '../database/database.service.js';
import {
  admissionApprovals,
  admissionInvitations,
  admissionSettings,
} from '../database/schema/admission.js';
import { account, user } from '../database/schema/auth.js';
import { rosterAudit } from '../database/schema/roster-audit.js';
import type { SeasonAdmission } from '../seasons/ensure-season-membership.js';

type Reader = Pick<AppDatabase, 'select'>;
export type LoginGrant =
  | { discordId: string; policy: 'guild'; guildId: string; guildDenials: number }
  | { discordId: string; policy: 'invite' };

export async function readAdmissionSettings(db: Reader, lock?: 'share' | 'update') {
  const query = db
    .select({ policy: admissionSettings.policy, guildId: admissionSettings.guildId })
    .from(admissionSettings)
    .where(eq(admissionSettings.id, 1))
    .limit(1);
  const [settings] = await (lock ? query.for(lock) : query);
  if (!settings?.guildId || (settings.policy !== 'guild' && settings.policy !== 'invite')) {
    throw new ServiceUnavailableException('Team admission settings are unavailable');
  }
  return { policy: settings.policy, guildId: settings.guildId };
}

function liveInvitation(discordId: string) {
  return and(
    eq(admissionInvitations.discordId, discordId),
    gt(admissionInvitations.expiresAt, sql`clock_timestamp()`),
  );
}

function linkedDiscord(discordId: string) {
  return and(eq(account.providerId, 'discord'), eq(account.accountId, discordId));
}

// Snapshot before the remote check. A newer denial invalidates an in-flight grant.
export async function guildDenialCount(db: Reader, discordId: string) {
  const [linked] = await db
    .select({ count: account.guildDenials })
    .from(account)
    .where(linkedDiscord(discordId))
    .limit(1);
  return linked?.count ?? 0;
}

export async function forgetGuildApproval(db: AppDatabase, discordId: string, guildId: string) {
  await db.transaction(async (tx) => {
    await tx.execute(authorizationLock());
    if ((await readAdmissionSettings(tx, 'share')).guildId !== guildId) return;
    const [linked] = await tx
      .update(account)
      .set({ guildDenials: sql`${account.guildDenials} + 1` })
      .where(linkedDiscord(discordId))
      .returning({ userId: account.userId });
    if (!linked) return;
    await tx
      .delete(admissionApprovals)
      .where(
        and(eq(admissionApprovals.policy, 'guild'), eq(admissionApprovals.userId, linked.userId)),
      );
  });
}

export async function canSignInByInvitation(db: Reader, discordId: string) {
  const [approved] = await db
    .select({ id: admissionApprovals.userId })
    .from(admissionApprovals)
    .innerJoin(account, eq(account.userId, admissionApprovals.userId))
    .where(and(linkedDiscord(discordId), eq(admissionApprovals.policy, 'invite')))
    .limit(1);
  if (approved) return true;
  const [pending] = await db
    .select({ id: admissionInvitations.discordId })
    .from(admissionInvitations)
    .where(liveInvitation(discordId))
    .limit(1);
  return !!pending;
}

async function hasInviteApproval(db: Reader, userId: string) {
  const [row] = await db
    .select({ id: admissionApprovals.userId })
    .from(admissionApprovals)
    .where(and(eq(admissionApprovals.userId, userId), eq(admissionApprovals.policy, 'invite')))
    .limit(1);
  return !!row;
}

// Better Auth has committed the local identity and session, but hasn't issued the cookie yet.
// Serialize with policy updates so a concurrent change either rejects or revokes this session.
export async function confirmLogin(db: AppDatabase, userId: string, grant: LoginGrant) {
  return db.transaction(async (tx) => {
    const current = await readAdmissionSettings(tx, 'share');
    if (
      current.policy !== grant.policy ||
      (grant.policy === 'guild' && current.guildId !== grant.guildId)
    )
      return false;
    const [linked] = await tx
      .select({ banned: user.banned, guildDenials: account.guildDenials })
      .from(account)
      .innerJoin(user, eq(user.id, account.userId))
      .where(and(linkedDiscord(grant.discordId), eq(account.userId, userId)))
      .for('share')
      .limit(1);
    if (!linked || linked.banned) return false;
    if (grant.policy === 'guild') {
      if (linked.guildDenials !== grant.guildDenials) return false;
      // Evidence for the last-admin check only. Every guild login still verifies remotely.
      await tx.insert(admissionApprovals).values({ userId, policy: 'guild' }).onConflictDoNothing();
      return true;
    }
    if (await hasInviteApproval(tx, userId)) return true;

    const [consumed] = await tx
      .delete(admissionInvitations)
      .where(liveInvitation(grant.discordId))
      .returning();
    if (!consumed) return hasInviteApproval(tx, userId);
    await tx.insert(admissionApprovals).values({ userId, policy: 'invite' });
    await tx.insert(rosterAudit).values({
      actor_user_id: userId,
      subject_user_id: userId,
      action: 'invitation_accepted',
      after: { discordId: grant.discordId },
    });
    return true;
  });
}

export function teamSeasonAdmission(
  db: Reader,
  guild: (userId: string, guildId: string) => ReturnType<SeasonAdmission>,
): SeasonAdmission {
  return async (userId) => {
    const { policy, guildId } = await readAdmissionSettings(db);
    const grant = policy === 'guild' ? await guild(userId, guildId) : undefined;
    return {
      async recheck(tx) {
        const current = await readAdmissionSettings(tx, 'share');
        if (current.policy !== policy || current.guildId !== guildId)
          throw new ForbiddenException('Admission policy changed. Sign in again.');
        if (grant) return grant.recheck(tx);
        if (!(await hasInviteApproval(tx, userId)))
          throw new ForbiddenException('A team invitation is required');
      },
    };
  };
}

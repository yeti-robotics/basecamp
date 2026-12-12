import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { AdmissionPolicy, AdmissionSettings } from '@repo/contracts/admission';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { AccessService } from '../access/access.service.js';
import { authorizationLock } from '../access/authorization-lock.js';
import { discordSeasonAdmission } from '../auth/discord-season-admission.js';
import { LinkedDiscordAdmissionService } from '../auth/linked-discord-admission.service.js';
import { canSignInByInvitation, readPolicy } from '../auth/team-admission.js';
import { type AppDatabase, DatabaseService } from '../database/database.service.js';
import { account, session } from '../database/schema/auth.js';
import {
  admissionApprovals,
  admissionInvitations as invitations,
  rosterAudit,
  admissionSettings as settings,
} from '../database/schema/index.js';

type Actor = { userId: string; sessionId: string };
type Transaction = Pick<AppDatabase, 'select' | 'execute' | 'insert' | 'update' | 'delete'>;

async function view(tx: Transaction, policy: AdmissionPolicy): Promise<AdmissionSettings> {
  if (policy === 'guild') return { policy, invitations: [] };
  const pending = await tx
    .select()
    .from(invitations)
    .where(gt(invitations.expiresAt, sql`clock_timestamp()`))
    .orderBy(invitations.expiresAt, invitations.discordId);
  return {
    policy,
    invitations: pending.map(({ discordId, expiresAt }) => ({
      discordId,
      expiresAt: expiresAt.toISOString(),
    })),
  };
}

@Injectable()
export class AdmissionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly access: AccessService,
    private readonly linkedAdmission: LinkedDiscordAdmissionService,
  ) {}

  status(actor: Actor) {
    return this.database.db.transaction(async (tx) =>
      view(tx, await this.authorize(tx, actor, 'share')),
    );
  }

  async setPolicy(actor: Actor, policy: AdmissionPolicy) {
    // Token refresh needs its own connection. The same Discord link is checked again under lock.
    const grant =
      policy === 'guild'
        ? await discordSeasonAdmission(this.database.db, this.linkedAdmission)(actor.userId)
        : null;
    return this.database.db.transaction(async (tx) => {
      const previous = await this.authorize(tx, actor, 'update');
      if (previous === policy) return view(tx, policy);
      if (grant) await grant.recheck(tx);
      // Only a fresh guild check can establish that a returning admin can sign in.
      await tx.delete(admissionApprovals).where(eq(admissionApprovals.policy, 'guild'));
      await tx
        .insert(admissionApprovals)
        .values({ userId: actor.userId, policy })
        .onConflictDoNothing();
      await tx.update(settings).set({ policy }).where(eq(settings.id, 1));
      await tx.delete(invitations);
      await tx.delete(session).where(ne(session.id, actor.sessionId));
      await tx.insert(rosterAudit).values({
        actor_user_id: actor.userId,
        subject_user_id: actor.userId,
        action: 'admission_policy_changed',
        before: { policy: previous },
        after: { policy },
      });
      return view(tx, policy);
    });
  }

  invite(actor: Actor, discordId: string) {
    return this.database.db.transaction(async (tx) => {
      const policy = await this.authorize(tx, actor, 'update');
      if (policy !== 'invite')
        throw new ConflictException('Enable invitation-only admission first.');
      if (await canSignInByInvitation(tx, discordId)) {
        throw new ConflictException('This Discord user is already invited or approved.');
      }
      const expiresAt = sql`clock_timestamp() + interval '168 hours'`;
      const [created] = await tx
        .insert(invitations)
        .values({ discordId, expiresAt })
        .onConflictDoUpdate({ target: invitations.discordId, set: { expiresAt } })
        .returning();
      await tx.insert(rosterAudit).values({
        actor_user_id: actor.userId,
        subject_user_id: actor.userId,
        action: 'admission_invitation_issued',
        before: null,
        after: created,
      });
      return view(tx, policy);
    });
  }

  revoke(actor: Actor, discordId: string) {
    return this.database.db.transaction(async (tx) => {
      const policy = await this.authorize(tx, actor, 'update');
      if (policy !== 'invite')
        throw new ConflictException('Enable invitation-only admission first.');
      const [revoked] = await tx
        .delete(invitations)
        .where(eq(invitations.discordId, discordId))
        .returning();
      if (!revoked && (await canSignInByInvitation(tx, discordId))) {
        throw new ConflictException(
          'This invitation was already accepted. Suspend the account in Roster to block access.',
        );
      }
      if (revoked) {
        await tx.insert(rosterAudit).values({
          actor_user_id: actor.userId,
          subject_user_id: actor.userId,
          action: 'admission_invitation_revoked',
          before: revoked,
          after: null,
        });
      }
      return view(tx, policy);
    });
  }

  private async authorize(tx: Transaction, actor: Actor, lock: 'share' | 'update') {
    await tx.execute(authorizationLock());
    const policy = await readPolicy(tx, lock);
    await this.access.assertTeamAdmin(tx, actor.userId, new Date());
    // A competing policy change may have revoked this session while the request was waiting.
    const [linked] = await tx
      .select({ id: account.id })
      .from(session)
      .innerJoin(account, eq(session.userId, account.userId))
      .where(
        and(
          eq(session.id, actor.sessionId),
          eq(session.userId, actor.userId),
          isNull(session.impersonatedBy),
          gt(session.expiresAt, sql`clock_timestamp()`),
          eq(account.providerId, 'discord'),
        ),
      )
      .for('share');
    if (!linked) throw new UnauthorizedException('Sign in with Discord to manage admission.');
    return policy;
  }
}

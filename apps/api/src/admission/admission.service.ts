import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { AdmissionPolicy, AdmissionSettings } from '@repo/contracts/admission';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { AccessService } from '../access/access.service.js';
import { authorizationLock } from '../access/authorization-lock.js';
import { DiscordOAuthSettings } from '../auth/discord-oauth-settings.js';
import { discordSeasonAdmission } from '../auth/discord-season-admission.js';
import { LinkedDiscordAdmissionService } from '../auth/linked-discord-admission.service.js';
import { canSignInByInvitation, readAdmissionSettings } from '../auth/team-admission.js';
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

async function view(
  tx: Transaction,
  { policy, guildId }: Pick<AdmissionSettings, 'policy' | 'guildId'>,
): Promise<AdmissionSettings> {
  if (policy === 'guild') return { policy, guildId, invitations: [] };
  const pending = await tx
    .select()
    .from(invitations)
    .where(gt(invitations.expiresAt, sql`clock_timestamp()`))
    .orderBy(invitations.expiresAt, invitations.discordId);
  return {
    policy,
    guildId,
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
    private readonly oauth: DiscordOAuthSettings,
  ) {}

  status(actor: Actor) {
    return this.database.db.transaction(async (tx) =>
      view(tx, await this.authorize(tx, actor, 'share')),
    );
  }

  oauthStatus(actor: Actor) {
    return this.database.db.transaction(async (tx) => {
      await this.authorize(tx, actor, 'share');
      return this.oauth.status(tx);
    });
  }

  stageOAuth(actor: Actor, credentials: { clientId: string; clientSecret: string }) {
    return this.database.db.transaction(async (tx) => {
      await this.authorize(tx, actor, 'update');
      return this.oauth.stage(tx, actor.userId, credentials);
    });
  }

  async setPolicy(actor: Actor, policy: AdmissionPolicy) {
    // Token refresh needs its own connection. The same Discord link is checked again under lock.
    const checked = policy === 'guild' ? await readAdmissionSettings(this.database.db) : null;
    const grant = checked
      ? await discordSeasonAdmission(this.database.db, this.linkedAdmission)(
          actor.userId,
          checked.guildId,
        )
      : null;
    return this.database.db.transaction(async (tx) => {
      const previous = await this.authorize(tx, actor, 'update');
      if (previous.policy === policy) return view(tx, previous);
      if (checked && checked.guildId !== previous.guildId)
        throw new ConflictException('Server changed. Try again.');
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
        before: { policy: previous.policy },
        after: { policy },
      });
      return view(tx, { ...previous, policy });
    });
  }

  async setServer(actor: Actor, guildId: string) {
    const grant = await discordSeasonAdmission(this.database.db, this.linkedAdmission)(
      actor.userId,
      guildId,
    );
    return this.database.db.transaction(async (tx) => {
      const current = await this.authorize(tx, actor, 'update');
      if (current.guildId === guildId) return view(tx, current);
      await grant.recheck(tx);
      await tx.update(settings).set({ guildId }).where(eq(settings.id, 1));
      await tx.delete(admissionApprovals).where(eq(admissionApprovals.policy, 'guild'));
      if (current.policy === 'guild')
        await tx.insert(admissionApprovals).values({ userId: actor.userId, policy: 'guild' });
      await tx.delete(session).where(ne(session.id, actor.sessionId));
      await tx.insert(rosterAudit).values({
        actor_user_id: actor.userId,
        subject_user_id: actor.userId,
        action: 'discord_server_changed',
        before: { guildId: current.guildId },
        after: { guildId },
      });
      return view(tx, { ...current, guildId });
    });
  }

  invite(actor: Actor, discordId: string) {
    return this.database.db.transaction(async (tx) => {
      const current = await this.authorize(tx, actor, 'update');
      if (current.policy !== 'invite')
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
      return view(tx, current);
    });
  }

  revoke(actor: Actor, discordId: string) {
    return this.database.db.transaction(async (tx) => {
      const current = await this.authorize(tx, actor, 'update');
      if (current.policy !== 'invite')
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
      return view(tx, current);
    });
  }

  private async authorize(tx: Transaction, actor: Actor, lock: 'share' | 'update') {
    await tx.execute(authorizationLock());
    const current = await readAdmissionSettings(tx, lock);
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
    return current;
  }
}

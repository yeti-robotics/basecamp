import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, or, sql } from 'drizzle-orm';
import { type AppDatabase, DatabaseService } from '../database/database.service.js';
import { account, session, user } from '../database/schema/auth.js';
import {
  admissionApprovals,
  admissionSettings,
  rosterAudit,
  season_memberships,
} from '../database/schema/index.js';
import {
  authorizationSeasonIds,
  effectiveSeasonMembership,
} from '../seasons/effective-season-membership.js';
import { seasonPermissions } from '../seasons/season-permissions.js';
import { authorizationLock } from './authorization-lock.js';

type AccessTransaction = Pick<AppDatabase, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

@Injectable()
export class AccessService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService,
  ) {}

  async isSuspended(userId: string): Promise<boolean> {
    const rows = await this.database.db
      .select({ banned: user.banned })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    return rows[0]?.banned === true;
  }

  async isDiscordIdentitySuspended(discordId: string): Promise<boolean> {
    const rows = await this.database.db
      .select({ banned: user.banned })
      .from(account)
      .innerJoin(user, eq(account.userId, user.id))
      .where(and(eq(account.providerId, 'discord'), eq(account.accountId, discordId)))
      .limit(1);
    return rows[0]?.banned === true;
  }

  async suspend(actorId: string, userId: string, reason?: string): Promise<void> {
    const normalizedReason = reason?.trim() || null;
    if (normalizedReason && normalizedReason.length > 500) {
      throw new BadRequestException('Suspension reason must be 500 characters or fewer');
    }
    await this.database.db.transaction(async (tx) => {
      await tx.execute(this.rosterLock());
      await this.assertTeamAdmin(tx, actorId, new Date());
      const [target] = await tx
        .select({ id: user.id, banned: user.banned })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);
      if (!target) throw new NotFoundException('Account not found');
      if (target.banned) return;

      await tx
        .update(user)
        .set({ banned: true, banReason: normalizedReason, banExpires: null })
        .where(eq(user.id, userId));
      await tx
        .delete(session)
        .where(or(eq(session.userId, userId), eq(session.impersonatedBy, userId)));
      await this.assertEffectiveAdminRemains(tx, new Date());
      await tx.insert(rosterAudit).values({
        actor_user_id: actorId,
        subject_user_id: userId,
        season_id: null,
        action: 'account_suspended',
        before: { banned: false },
        after: { banned: true },
        reason: normalizedReason,
      });
    });
  }

  async restore(actorId: string, userId: string): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      await tx.execute(this.rosterLock());
      await this.assertTeamAdmin(tx, actorId, new Date());
      const [target] = await tx
        .select({ id: user.id, banned: user.banned })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);
      if (!target) throw new NotFoundException('Account not found');
      if (!target.banned) return;

      await tx
        .update(user)
        .set({ banned: false, banReason: null, banExpires: null })
        .where(eq(user.id, userId));
      await tx.insert(rosterAudit).values({
        actor_user_id: actorId,
        subject_user_id: userId,
        season_id: null,
        action: 'account_restored',
        before: { banned: true },
        after: { banned: false },
      });
    });
  }

  async assertEffectiveAdminRemains(tx: AccessTransaction, now: Date): Promise<void> {
    if ((await this.effectiveAdminCount(tx, now)) === 0) {
      throw new ConflictException(
        'This action would leave the installation without an active Team Admin',
      );
    }
  }

  async assertTeamAdmin(tx: AccessTransaction, userId: string, now: Date): Promise<void> {
    const [accountRow] = await tx
      .select({ banned: user.banned })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (!accountRow || accountRow.banned) {
      throw new ForbiddenException('An active Team Admin account is required');
    }

    const seasonIds = await authorizationSeasonIds(tx, this.timeZone(), now);
    const membership = await effectiveSeasonMembership(tx, userId, seasonIds);
    if (!seasonPermissions(membership).has('team.manage')) {
      throw new ForbiddenException('An active Team Admin assignment is required');
    }
  }

  private async effectiveAdminCount(tx: AccessTransaction, now: Date): Promise<number> {
    const { primaryId, fallbackId } = await authorizationSeasonIds(tx, this.timeZone(), now);
    if (primaryId === undefined) return 0;

    const membershipsIn = (seasonId: number) =>
      tx
        .select({
          userId: season_memberships.user_id,
          role: season_memberships.role,
          state: season_memberships.state,
          banned: user.banned,
          // Keep unapproved rows in the result so they still shadow prior assignments.
          admitted: sql<boolean>`exists (
            select 1 from ${admissionApprovals}
            inner join ${admissionSettings} on ${admissionSettings.policy} = ${admissionApprovals.policy}
            inner join ${account} on ${account.userId} = ${admissionApprovals.userId}
            where ${admissionApprovals.userId} = ${user.id} and ${account.providerId} = 'discord'
          )`,
        })
        .from(season_memberships)
        .innerJoin(user, eq(season_memberships.user_id, user.id))
        .where(eq(season_memberships.season_id, seasonId));

    const primaryRows = await membershipsIn(primaryId);
    const currentUsers = new Set(primaryRows.map((row) => row.userId));
    const fallbackRows = fallbackId === undefined ? [] : await membershipsIn(fallbackId);
    const effectiveRows = [
      ...primaryRows,
      ...fallbackRows.filter((row) => !currentUsers.has(row.userId)),
    ];
    return effectiveRows.filter(
      (row) => row.admitted && !row.banned && seasonPermissions(row).has('team.manage'),
    ).length;
  }

  private rosterLock() {
    return authorizationLock();
  }

  private timeZone(): string {
    return this.config.get<string>('BASECAMP_TIME_ZONE') ?? 'UTC';
  }
}

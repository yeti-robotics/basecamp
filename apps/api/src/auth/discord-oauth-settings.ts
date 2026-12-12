import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DiscordOAuthSettings as OAuthStatus } from '@repo/contracts/admission';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { AccessService } from '../access/access.service.js';
import { SettingsCipher } from '../common/settings-cipher.js';
import { type AppDatabase, DatabaseService } from '../database/database.service.js';
import { session } from '../database/schema/auth.js';
import { discordOAuthSettings as settings } from '../database/schema/discord-oauth.js';
import { rosterAudit } from '../database/schema/roster-audit.js';
import { credentials, type DiscordOAuthCredentials } from './discord-oauth-credentials.js';

export type { DiscordOAuthCredentials } from './discord-oauth-credentials.js';

type Transaction = Pick<AppDatabase, 'select' | 'insert' | 'update'>;

// A fresh encryption nonce distinguishes two staged rotations of the same client ID.
function version(ciphertext: string) {
  return createHash('sha256').update(ciphertext).digest('hex');
}

async function read(tx: Pick<AppDatabase, 'select'>) {
  const [row] = await tx.select().from(settings).where(eq(settings.id, 1));
  if (!row)
    throw new ServiceUnavailableException(
      'Set Discord OAuth credentials with the operator command before starting Basecamp.',
    );
  return row;
}

@Injectable()
export class DiscordOAuthSettings {
  private readonly cipher: SettingsCipher;
  private loaded?: { clientId: string; version: string };

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService,
    private readonly access: AccessService,
  ) {
    this.cipher = new SettingsCipher(config.get<string>('BOT_SETTINGS_ENCRYPTION_KEY'), 'oauth');
  }

  private decrypt(ciphertext: string): DiscordOAuthCredentials {
    try {
      return credentials.parse(JSON.parse(this.cipher.decrypt(ciphertext)));
    } catch {
      throw new ServiceUnavailableException(
        'Cannot decrypt Discord OAuth settings. Check BOT_SETTINGS_ENCRYPTION_KEY or recover the installation.',
      );
    }
  }

  // Called by the AUTH factory once, before Better Auth is constructed.
  async load() {
    const row = await read(this.database.db);
    const pair = this.decrypt(row.pending ?? row.active);
    const pendingVersion = row.pending == null ? null : version(row.pending);
    this.loaded = { clientId: pair.clientId, version: pendingVersion ?? version(row.active) };
    return { ...pair, pendingVersion };
  }

  async isCurrent() {
    const row = await read(this.database.db);
    const loaded = this.loaded?.version;
    return (
      loaded === version(row.active) || (row.pending !== null && loaded === version(row.pending))
    );
  }

  async status(tx: Pick<AppDatabase, 'select'>): Promise<OAuthStatus> {
    const row = await read(tx);
    const active = this.decrypt(row.active);
    if (!this.loaded) throw new ServiceUnavailableException('Discord sign-in has not started.');
    return {
      clientId: active.clientId,
      pendingClientId: row.pending == null ? null : this.decrypt(row.pending).clientId,
      loadedClientId: this.loaded.clientId,
      activeLoaded: this.loaded.version === version(row.active),
      pendingLoaded: row.pending != null && this.loaded.version === version(row.pending),
    };
  }

  // The caller holds authorizationLock and has verified the session and Team Admin role.
  async stage(tx: Transaction, actorId: string, input: DiscordOAuthCredentials) {
    const row = await read(tx);
    if (!this.loaded || this.loaded.version !== version(row.active))
      throw new ConflictException('Restart the API before staging another change.');
    if (row.pending !== null) {
      throw new ConflictException('Confirm or discard the pending Discord credentials first.');
    }
    const parsed = credentials.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Enter a Discord client ID and secret.');
    try {
      const pending = this.cipher.encrypt(JSON.stringify(parsed.data));
      await tx.update(settings).set({ pending }).where(eq(settings.id, 1));
    } catch {
      // Drizzle errors may include bound parameters.
      throw new ServiceUnavailableException(
        'Could not save Discord OAuth settings. Check BOT_SETTINGS_ENCRYPTION_KEY and database access.',
      );
    }
    await tx.insert(rosterAudit).values({
      actor_user_id: actorId,
      subject_user_id: actorId,
      action: 'discord_oauth_staged',
      after: { clientId: parsed.data.clientId },
    });
    return this.status(tx);
  }

  // Called inside the login transaction under authorizationLock.
  async confirm(
    tx: Transaction & Pick<AppDatabase, 'delete' | 'execute'>,
    userId: string,
    pendingVersion: string | null,
    sessionId: string,
  ) {
    const loaded = this.loaded;
    if (!loaded) throw new ServiceUnavailableException('Discord sign-in has not started.');

    const [live] = await tx
      .select({ id: session.id })
      .from(session)
      .where(
        and(
          eq(session.id, sessionId),
          eq(session.userId, userId),
          isNull(session.impersonatedBy),
          gt(session.expiresAt, sql`clock_timestamp()`),
        ),
      )
      .for('share');
    if (!live) throw new ForbiddenException('The sign-in session is no longer active.');
    const row = await read(tx);
    // An older API instance must stop issuing sessions after a promotion or recovery.
    if (version(row.active) === loaded.version) return;
    if (
      !row.pending ||
      version(row.pending) !== loaded.version ||
      loaded.version !== pendingVersion
    ) {
      throw new ForbiddenException(
        'Discord credentials changed. Restart the API and sign in again.',
      );
    }
    try {
      await this.access.assertTeamAdmin(tx, userId, new Date());
    } catch (error) {
      if (error instanceof ForbiddenException) return;
      throw error;
    }
    await tx
      .update(settings)
      .set({
        active: sql`${settings.pending}`,
        pending: null,
      })
      .where(eq(settings.id, 1));
    await tx.delete(session).where(ne(session.id, sessionId));
    await tx.insert(rosterAudit).values({
      actor_user_id: userId,
      subject_user_id: userId,
      action: 'discord_oauth_confirmed',
      after: { clientId: loaded.clientId },
    });
  }
}

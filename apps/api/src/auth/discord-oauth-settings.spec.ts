import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { BotTokenCipher } from '../bot/bot-token-cipher.js';
import { SettingsCipher } from '../common/settings-cipher.js';
import { discordOAuthSettings } from '../database/schema/discord-oauth.js';
import { DiscordOAuthSettings } from './discord-oauth-settings.js';

const key = Buffer.alloc(32, 7).toString('base64');
const initial = { clientId: '100000000000000016', clientSecret: 'first-secret' };
const cipher = new SettingsCipher(key, 'oauth');
const replacement = { clientId: '100000000000000018', clientSecret: 'replacement-secret' };

function installation() {
  const row = { active: cipher.encrypt(JSON.stringify(initial)), pending: null as string | null };
  const audit: unknown[] = [];
  const assertTeamAdmin = vi.fn();
  const revoke = vi.fn();
  const live = vi.fn().mockResolvedValue([{ id: 'session' }]);
  const tx = {
    execute: vi.fn(),
    select: () => ({
      from: (table: unknown) => ({
        where: () =>
          table === discordOAuthSettings ? (row.active || row.pending ? [row] : []) : { for: live },
      }),
    }),
    insert: () => ({ values: (value: unknown) => audit.push(value) }),
    update: () => ({
      set: (changes: { pending: string | null }) => ({
        where: () => {
          if (changes.pending === null) row.active = row.pending!;
          row.pending = changes.pending;
        },
      }),
    }),
    delete: () => ({ where: revoke }),
  };
  const db = { ...tx, transaction: (fn: (tx: unknown) => unknown) => fn(tx) };
  function restart(encryptionKey = key) {
    return new DiscordOAuthSettings(
      { db } as never,
      new ConfigService({ BOT_SETTINGS_ENCRYPTION_KEY: encryptionKey }),
      { assertTeamAdmin } as never,
    );
  }
  return { tx, row, restart, assertTeamAdmin, audit, revoke, live };
}

describe('Discord OAuth rotation', () => {
  it('stages an encrypted pair, then promotes it only after a fresh Team Admin sign-in', async () => {
    const { restart, tx, row, audit, assertTeamAdmin, revoke, live } = installation();
    const original = restart();
    expect(await original.load()).toMatchObject({
      clientId: initial.clientId,
      pendingVersion: null,
    });
    expect(await original.isCurrent()).toBe(true);
    live.mockResolvedValueOnce([]);
    await expect(original.confirm(tx as never, 'admin', null, 'revoked')).rejects.toMatchObject({
      status: 403,
    });
    const status = await original.stage(tx as never, 'admin', replacement);
    expect(status).toMatchObject({
      clientId: initial.clientId,
      loadedClientId: initial.clientId,
      pendingClientId: replacement.clientId,
      pendingLoaded: false,
    });
    expect(JSON.stringify({ row, status, audit })).not.toContain(replacement.clientSecret);
    expect(JSON.stringify(status)).not.toContain(row.pending!);
    expect(() =>
      new BotTokenCipher(new ConfigService({ BOT_SETTINGS_ENCRYPTION_KEY: key })).decrypt(
        row.pending!,
      ),
    ).toThrow();

    const trial = restart();
    const loaded = await trial.load();
    expect(loaded).toMatchObject(replacement);
    expect(await trial.status(tx as never)).toMatchObject({ pendingLoaded: true });
    const version = loaded.pendingVersion!;
    assertTeamAdmin.mockRejectedValueOnce(new ForbiddenException());
    await trial.confirm(tx as never, 'student', version, 'session');
    live.mockResolvedValueOnce([]);
    await expect(trial.confirm(tx as never, 'admin', version, 'expired')).rejects.toMatchObject({
      status: 403,
    });
    expect((await trial.status(tx as never)).clientId).toBe(initial.clientId);
    expect(revoke).not.toHaveBeenCalled();

    await trial.confirm(tx as never, 'admin', version, 'session');
    expect(row.pending).toBeNull();
    expect(await original.isCurrent()).toBe(false);
    expect(await trial.isCurrent()).toBe(true);
    await expect(original.confirm(tx as never, 'admin', null, 'retired')).rejects.toMatchObject({
      status: 403,
    });
    await trial.confirm(tx as never, 'admin', version, 'second-sign-in');
    expect(revoke).toHaveBeenCalledOnce();
    expect(await restart().load()).toEqual({ ...replacement, pendingVersion: null });
    expect(audit).toContainEqual(expect.objectContaining({ action: 'discord_oauth_confirmed' }));
    expect(JSON.stringify(audit)).not.toContain(replacement.clientSecret);
  });

  it('recognizes retired processes after a secret-only rotation', async () => {
    const { restart, tx } = installation();
    const original = restart();
    await original.load();
    await original.stage(tx as never, 'admin', { ...initial, clientSecret: 'changed' });
    const trial = restart();
    const { pendingVersion } = await trial.load();
    await trial.confirm(tx as never, 'admin', pendingVersion, 'fresh');
    expect(await original.status(tx as never)).toMatchObject({
      activeLoaded: false,
      pendingLoaded: false,
      clientId: initial.clientId,
    });
    await expect(original.stage(tx as never, 'admin', replacement)).rejects.toMatchObject({
      status: 409,
    });
    expect(await trial.status(tx as never)).toMatchObject({ activeLoaded: true });
  });

  it('does not expose bound ciphertext when a database write fails', async () => {
    const { restart, tx } = installation();
    const service = restart();
    await service.load();
    vi.spyOn(tx, 'update').mockImplementation(() => {
      throw new Error('query with sensitive parameter');
    });
    await expect(service.stage(tx as never, 'admin', replacement)).rejects.toMatchObject({
      status: 503,
      message: expect.not.stringContaining('sensitive parameter'),
    });
  });

  it('does not promote a newer secret for the same client from an older process', async () => {
    const { restart, tx, row, revoke } = installation();
    const service = restart();
    await service.load();
    await service.stage(tx as never, 'admin', replacement);
    const trial = restart();
    const { pendingVersion } = await trial.load();
    await expect(trial.stage(tx as never, 'admin', replacement)).rejects.toMatchObject({
      status: 409,
    });
    // After an operator discards the pending credentials, a different rotation can begin.
    row.pending = null;
    await expect(trial.stage(tx as never, 'admin', replacement)).rejects.toMatchObject({
      status: 409,
    });
    await service.stage(tx as never, 'admin', { ...replacement, clientSecret: 'a-new-secret' });
    await expect(
      trial.confirm(tx as never, 'admin', pendingVersion, 'session'),
    ).rejects.toMatchObject({
      status: 403,
    });
    expect((await trial.status(tx as never)).clientId).toBe(initial.clientId);
    expect(revoke).not.toHaveBeenCalled();
    expect(await trial.status(tx as never)).toMatchObject({ pendingLoaded: false });
  });

  it('fails closed on a missing key or unreadable saved pair without revealing sensitive data', async () => {
    const { restart, row } = installation();
    await expect(restart('').load()).rejects.toMatchObject({ status: 503 });
    row.active = '';
    await expect(restart().load()).rejects.toMatchObject({ status: 503 });
    row.active = 'corrupt-sensitive-data';
    await expect(restart().load()).rejects.toMatchObject({
      status: 503,
      message: expect.not.stringContaining(row.active),
    });
  });
});

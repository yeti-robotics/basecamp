import { generateKeyPairSync } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsCipher } from '../common/settings-cipher.js';
import { googleSettings } from '../database/schema/google.js';
import { seasons } from '../database/schema/seasons.js';
import { teamSettings } from '../database/schema/team-settings.js';
import { GoogleCredentialStore } from './google-credential-store.js';
import { GoogleSettingsService } from './google-settings.service.js';
import { GoogleSheets, GoogleSheetsError } from './google-sheets.js';
import type { Settings } from './google-store.js';

const key = Buffer.alloc(32, 1).toString('base64');
const input = {
  credentials: {
    type: 'service_account',
    client_email: 'attendance@basecamp-test.iam.gserviceaccount.com',
    private_key: generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString(),
  },
  spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/team-sheet/edit#gid=0',
  enabled: true,
};

function setup() {
  const state: Settings[] = [];
  const tx = {
    execute: async () => ({ rows: [{ locked: true }] }),
    select: () => ({
      from: (table: unknown) => {
        if (table === googleSettings) return state;
        if (table === seasons) return { orderBy: () => [] };
        if (table === teamSettings) return { limit: () => [] };
        throw Error('Unexpected table');
      },
    }),
    delete: () => state.splice(0),
    insert: () => ({ values: (settings: Settings) => state.push(settings) }),
    update: () => ({ set: (patch: Partial<Settings>) => Object.assign(state[0], patch) }),
  };
  const db = { ...tx, transaction: (run: (transaction: typeof tx) => Promise<void>) => run(tx) };
  const keys = new GoogleCredentialStore({ get: () => key } as unknown as ConfigService);
  const wake = vi.fn();
  const assertTeamAdmin = vi.fn().mockResolvedValue(undefined);
  const test = vi.spyOn(GoogleSheets.prototype, 'test').mockResolvedValue(undefined);
  const service = new GoogleSettingsService({ db } as never, { assertTeamAdmin } as never, keys, {
    wake,
  } as never);
  return { service, state, wake, test, keys, assertTeamAdmin };
}
afterEach(() => vi.restoreAllMocks());
describe('Google settings', () => {
  it('only saves verified credentials, bound to the Google setting, and queues the backfill once', async () => {
    const { service, keys, state, wake, test } = setup();
    await expect(service.test(input)).resolves.toBeUndefined();
    expect(state).toHaveLength(0);
    const result = await service.save('admin', input);
    expect(result).toMatchObject({ email: input.credentials.client_email, syncing: true });
    expect(JSON.stringify(result)).not.toContain('PRIVATE KEY');
    expect(result).not.toHaveProperty('ciphertext');
    expect(state[0].pending).toBe('all');
    expect(state[0].ciphertext).not.toContain('PRIVATE KEY');
    expect(keys.read(state[0].ciphertext).private_key).toBe(input.credentials.private_key);
    expect(() => new SettingsCipher(key, 'oauth').decrypt(state[0].ciphertext)).toThrow();
    await expect(service.sync('admin', { all: true })).rejects.toMatchObject({ status: 409 });
    expect(wake).toHaveBeenCalledTimes(1);
    state[0].pending = null;
    test.mockRejectedValue(new GoogleSheetsError('Unavailable'));
    await service.save('admin', { spreadsheetUrl: input.spreadsheetUrl, enabled: false });
    expect(wake).toHaveBeenCalledTimes(1);
    await service.disconnect('admin');
    expect(state).toHaveLength(0);
  });

  it('rejects invalid destinations and failed probes without changing the connection', async () => {
    const { service, state, test } = setup();
    await expect(
      service.save('admin', {
        ...input,
        spreadsheetUrl: 'https://docs.google.com.example.org/spreadsheets/d/other',
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(test).not.toHaveBeenCalled();
    test.mockRejectedValueOnce(new GoogleSheetsError('Access denied.'));
    await expect(service.save('admin', input)).rejects.toMatchObject({ status: 400 });
    expect(state).toHaveLength(0);
  });

  it('rechecks Team Admin access after a slow connection test before saving', async () => {
    const { service, assertTeamAdmin, state } = setup();
    assertTeamAdmin.mockRejectedValue(new Error('Role changed'));
    await expect(service.save('admin', input)).rejects.toThrow('Role changed');
    expect(state).toHaveLength(0);
  });
});

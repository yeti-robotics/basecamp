import { ConfigService } from '@nestjs/config';
import { generateAttendanceCode } from '@repo/attendance-code';
import { describe, expect, it, vi } from 'vitest';
import { SettingsCipher } from '../common/settings-cipher.js';
import { AttendanceCodeService } from './attendance-code.service.js';
import { AttendanceSettingsService } from './attendance-settings.service.js';

const key = Buffer.alloc(32, 1).toString('base64');

function fixture(encryptionKey = key) {
  const query = {
    from: () => query,
    leftJoin: () => query,
    limit: vi.fn().mockResolvedValue([]),
  };
  const onConflictDoUpdate = vi.fn();
  const values = vi.fn().mockReturnValue({ onConflictDoUpdate });
  const db = { select: () => query, insert: () => ({ values }) };
  const service = new AttendanceSettingsService(
    { db } as never,
    new ConfigService({ BASECAMP_ENCRYPTION_KEY: encryptionKey }),
  );
  return { service, onConflictDoUpdate, values, rows: query.limit };
}

describe('AttendanceSettingsService', () => {
  it('locks the monitor until an admin sets a password', async () => {
    const { service } = fixture();
    await expect(service.status()).resolves.toEqual({
      creditRules: { staleMinutes: 1080, creditMinutes: 90, meetingPercent: null },
      displayPasswordConfigured: false,
      updatedAt: null,
      updatedBy: null,
    });
    await expect(service.currentVersion()).resolves.toBeNull();
    await expect(service.readSeed()).resolves.toBeNull();
    await expect(service.verifyPassword('')).resolves.toBeNull();
  });

  it('persists only an encrypted seed and reuses it after a restart', async () => {
    const { service, values, onConflictDoUpdate } = fixture();
    await service.setPassword('display password', 'admin-id');
    const ciphertext = values.mock.calls[0][0].totp_seed_ciphertext;
    const seed = new SettingsCipher(key, 'attendance-totp').decrypt(ciphertext);
    expect(seed).toMatch(/^[A-Z2-7]{32}$/);
    expect(JSON.stringify(values.mock.calls)).not.toContain(seed);
    expect(onConflictDoUpdate.mock.calls[0][0].set).not.toHaveProperty('totp_seed_ciphertext');
    const restarted = fixture();
    restarted.rows.mockResolvedValue([{ ciphertext }]);
    await expect(restarted.service.readSeed()).resolves.toBe(seed);
    const code = await generateAttendanceCode(seed, 240000);
    await expect(new AttendanceCodeService(restarted.service).verify(code, 240000)).resolves.toBe(
      true,
    );
    expect(() => new SettingsCipher(key, 'oauth').decrypt(ciphertext)).toThrow();
  });

  it('fails closed on a wrong encryption key or corrupted seed without replacing it', async () => {
    const ciphertext = new SettingsCipher(key, 'attendance-totp').encrypt('A'.repeat(32));
    for (const [saved, configuredKey] of [
      [ciphertext, Buffer.alloc(32, 2).toString('base64')],
      [ciphertext.slice(0, -4), key],
    ] as const) {
      const { service, rows, values } = fixture(configuredKey);
      rows.mockResolvedValue([{ ciphertext: saved }]);
      await expect(service.readSeed()).rejects.toThrow('Unable to decrypt saved credentials');
      expect(values).not.toHaveBeenCalled();
    }
  });

  it('rejects an invalid stored hash', async () => {
    const { service, rows } = fixture();
    rows.mockResolvedValue([{ hash: 'invalid', version: 1 }]);
    await expect(service.verifyPassword('incorrect')).resolves.toBeNull();
  });

  it('salts each save, records the actor, and authenticates against the saved version', async () => {
    const { service, values, rows } = fixture();
    const password = 'new password ';
    await service.setPassword(password, 'admin-id');
    await service.setPassword(password, 'admin-id');
    const [first, second] = values.mock.calls.map(([value]) => value);
    expect(second.updated_by).toBe('admin-id');
    expect(second.display_password_hash).not.toBe(first.display_password_hash);
    expect(JSON.stringify(values.mock.calls)).not.toContain(password);
    const updatedAt = new Date();
    rows
      .mockResolvedValueOnce([{ updatedAt, name: 'Admin' }])
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        { hash: second.display_password_hash, version: 2, updatedAt, name: 'Admin' },
      ]);
    await expect(service.status()).resolves.toEqual({
      creditRules: { staleMinutes: 1080, creditMinutes: 90, meetingPercent: null },
      displayPasswordConfigured: true,
      updatedAt,
      updatedBy: { name: 'Admin' },
    });
    await expect(service.currentVersion()).resolves.toBe(2);
    await expect(service.verifyPassword('incorrect')).resolves.toBeNull();
    await expect(service.verifyPassword(password.trim())).resolves.toBeNull();
    await expect(service.verifyPassword(password)).resolves.toBe(2);
  });
});

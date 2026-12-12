import { describe, expect, it, vi } from 'vitest';
import { AttendanceSettingsService } from './attendance-settings.service.js';

function fixture(fallback?: string) {
  const query = {
    from: () => query,
    leftJoin: () => query,
    limit: vi.fn().mockResolvedValue([]),
  };
  const values = vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn() });
  const db = { select: () => query, insert: () => ({ values }) };
  const service = new AttendanceSettingsService({ db } as never, { get: () => fallback } as never);
  return { service, values, rows: query.limit };
}

describe('AttendanceSettingsService', () => {
  it('locks the monitor when neither password source is configured', async () => {
    const { service } = fixture();
    await expect(service.status()).resolves.toEqual({
      displayPasswordConfigured: false,
      updatedAt: null,
      updatedBy: null,
    });
    await expect(service.currentVersion()).resolves.toBeNull();
    await expect(service.verifyPassword('')).resolves.toBeNull();
  });

  it('uses version zero only for a valid environment password before setup', async () => {
    const { service, rows } = fixture('legacy');
    await expect(service.currentVersion()).resolves.toBe(0);
    await expect(service.verifyPassword('legacy')).resolves.toBe(0);
    await expect(service.verifyPassword('incorrect')).resolves.toBeNull();
    rows.mockResolvedValue([{ hash: 'invalid', version: 1 }]);
    await expect(service.verifyPassword('legacy')).resolves.toBeNull();
  });

  it('salts each save, records the actor, and authenticates against the saved version', async () => {
    const { service, values, rows } = fixture('legacy');
    const password = 'new password ';
    await service.setPassword(password, 'admin-id');
    await service.setPassword(password, 'admin-id');
    const [first, second] = values.mock.calls.map(([value]) => value);
    expect(second.updated_by).toBe('admin-id');
    expect(second.display_password_hash).not.toBe(first.display_password_hash);
    expect(JSON.stringify(values.mock.calls)).not.toContain(password);
    const updatedAt = new Date();
    rows.mockResolvedValue([
      { hash: second.display_password_hash, version: 2, updatedAt, name: 'Admin' },
    ]);
    await expect(service.status()).resolves.toEqual({
      displayPasswordConfigured: true,
      updatedAt,
      updatedBy: { name: 'Admin' },
    });
    await expect(service.currentVersion()).resolves.toBe(2);
    await expect(service.verifyPassword('legacy')).resolves.toBeNull();
    await expect(service.verifyPassword(password.trim())).resolves.toBeNull();
    await expect(service.verifyPassword(password)).resolves.toBe(2);
  });
});

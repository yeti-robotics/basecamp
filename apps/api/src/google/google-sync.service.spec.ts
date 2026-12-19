import { afterEach, describe, expect, it, vi } from 'vitest';
import { googleSettings } from '../database/schema/google.js';
import { seasons } from '../database/schema/seasons.js';
import { teamSettings } from '../database/schema/team-settings.js';
import { GoogleSheets, GoogleSheetsError } from './google-sheets.js';
import type { Settings } from './google-store.js';
import { GoogleSyncService } from './google-sync.service.js';

const previous = { id: 1, name: '2025–26', starts_on: '2025-05-15', ends_on: '2026-05-14' };
const current = { id: 2, name: '2026–27', starts_on: '2026-05-15', ends_on: '2027-05-14' };

function fixture(overrides: Partial<Settings> = {}) {
  const saved: Settings = {
    id: 1,
    enabled: true,
    pending: null,
    lastCoverageDay: '2026-05-14',
    lastAttemptDay: '2026-05-14',
    recordCount: 30,
    lastSuccessAt: new Date('2026-05-14T07:00Z'),
    error: null,
    ciphertext: 'sealed',
    email: 'test@example.invalid',
    spreadsheetId: 'test',
    ...overrides,
  };
  const tx = {
    execute: vi.fn(async () => ({ rows: [{ locked: true }] })),
    select: () => ({
      from: (table: unknown) => {
        if (table === googleSettings) return [saved];
        if (table === teamSettings) return { limit: () => [{ timeZone: 'America/New_York' }] };
        if (table === seasons) return { orderBy: () => [current, previous] };
        throw Error('unexpected table');
      },
    }),
    update: () => ({ set: (patch: Partial<Settings>) => Object.assign(saved, patch) }),
  };
  const db = { transaction: (run: (t: typeof tx) => Promise<unknown>) => run(tx) };
  const publish = vi.spyOn(GoogleSheets.prototype, 'publish').mockResolvedValue(undefined);
  const rows = vi.fn(async () => [['Member Name'], ['Ada Lovelace']]);
  const worker = new GoogleSyncService(
    { db } as never,
    { rows } as never,
    { read: () => ({}) } as never,
  );
  return { worker, publish, saved, tx };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('automatic and requested Google exports', () => {
  it('keeps the last good result on failure and catches up the outgoing season once', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-15T06:58:59Z'));
    const { worker, publish, saved } = fixture();
    publish.mockRejectedValueOnce(new GoogleSheetsError('Check spreadsheet access.'));
    worker.onModuleInit();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(publish).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(saved).toMatchObject({
      recordCount: 30,
      lastSuccessAt: new Date('2026-05-14T07:00Z'),
      error: 'Check spreadsheet access.',
      pending: null,
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(publish).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-05-16T07:00Z'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(publish.mock.calls[1][0].map((t) => t.id)).toEqual([2, 1]);
    expect(saved).toMatchObject({ recordCount: 2, error: null, pending: null });
    vi.setSystemTime(new Date('2026-05-17T07:00Z'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(publish.mock.calls[2][0].map((t) => t.id)).toEqual([2]);
    await worker.onModuleDestroy();
  });

  it('resumes a queued manual export while automatic sync is paused and drains before shutdown', async () => {
    const { worker, publish, saved } = fixture({ enabled: false, pending: 2 });
    worker.wake();
    worker.wake();
    await worker.onModuleDestroy();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls[0][0].map((t) => t.id)).toEqual([2]);
    expect(saved).toMatchObject({ pending: null, recordCount: 1, lastCoverageDay: '2026-05-14' });
  });

  it('leaves a request alone when another instance owns the export', async () => {
    const { worker, publish, saved, tx } = fixture({ pending: 'all' });
    tx.execute.mockResolvedValue({ rows: [{ locked: false }] });
    worker.wake();
    await worker.onModuleDestroy();
    expect(publish).not.toHaveBeenCalled();
    expect(saved.pending).toBe('all');
  });
});

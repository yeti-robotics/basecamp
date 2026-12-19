import { describe, expect, it } from 'vitest';
import { exportSeasons, schedule } from './schedule.js';

describe('Google attendance schedule', () => {
  const zone = 'America/Los_Angeles';
  it('runs once from 3 AM local, including the spring clock change and late starts', () => {
    const last = '2026-03-07';
    expect(schedule(new Date('2026-03-08T09:59Z'), zone, last, last)).toBeNull();
    expect(schedule(new Date('2026-03-08T10:00Z'), zone, last, last)).toBe('daily');
    expect(schedule(new Date('2026-03-09T01:00Z'), zone, last, last)).toBe('daily');
    expect(schedule(new Date('2026-03-09T01:00Z'), zone, '2026-03-08', last)).toBeNull();
  });
  it('retries an incomplete initial backfill on the next automatic run', () => {
    expect(schedule(new Date('2026-04-01T15:00Z'), zone, '2026-03-31', null)).toBe('all');
  });
  const past = { id: 1, starts_on: '2024-05-15', ends_on: '2025-05-14' };
  const outgoing = { id: 2, starts_on: '2025-05-15', ends_on: '2026-05-14' };
  const current = { id: 3, starts_on: '2026-05-15', ends_on: '2027-05-14' };
  const seasons = [past, outgoing, current];
  it('finalizes the outgoing season once even after downtime', () => {
    expect(exportSeasons(seasons, 'daily', '2026-05-17', '2026-05-14')).toEqual([
      outgoing,
      current,
    ]);
    expect(exportSeasons(seasons, 'daily', '2026-05-18', '2026-05-17')).toEqual([current]);
  });
  it('allows targeted historical refreshes without touching other tabs', () => {
    expect(exportSeasons(seasons, 1, '2026-05-17', '2026-05-14')).toEqual([past]);
    expect(exportSeasons(seasons, 'all', '2026-05-17', null)).toEqual(seasons);
  });
});

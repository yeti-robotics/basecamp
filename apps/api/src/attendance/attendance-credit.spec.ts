import { describe, expect, it, vi } from 'vitest';
import { defaultCreditRules, isStaleSession, missedCheckout } from './attendance-credit.js';

const start = new Date('2026-01-03T23:00:00Z');
const now = new Date(+start + 86400000);
const record = {
  id: 1,
  userId: '1',
  category: 'meeting' as const,
  eventId: null,
  checkedInAt: start.toISOString(),
  checkedOutAt: null,
};
const rules = { staleMinutes: 120, creditMinutes: 35, meetingPercent: 60 };

function reader(duration?: number) {
  const query = {
    from: () => query,
    where: () => query,
    orderBy: () => query,
    limit: () => (duration ? [{ id: 5, start, end: new Date(+start + duration * 60000) }] : []),
  };
  return { select: vi.fn(() => query) };
}

describe('missed checkout rules', () => {
  it('keeps a 9 AM build active through 9 PM and the full 18-hour grace period', () => {
    const arrival = new Date('2026-01-03T09:00:00Z');
    const missingAt = (time: string) =>
      isStaleSession('UTC', arrival, new Date(time), defaultCreditRules);
    expect(missingAt('2026-01-03T21:00:00Z')).toBe(false);
    expect(missingAt('2026-01-04T00:00:00Z')).toBe(false);
    expect(missingAt('2026-01-04T03:00:00Z')).toBe(false);
    expect(missingAt('2026-01-04T03:00:00.001Z')).toBe(true);
  });

  it('requires both a team date change and strictly more than the configured delay', () => {
    const at = new Date(+start + 120 * 60000);
    expect(isStaleSession('UTC', start, at, rules)).toBe(false);
    expect(isStaleSession('UTC', start, new Date(+at + 1), rules)).toBe(true);
    expect(isStaleSession('America/New_York', start, new Date(+at + 1), rules)).toBe(false);
    expect(isStaleSession('UTC', start, new Date(+at + 1), defaultCreditRules)).toBe(false);
  });
  it('credits the selected percentage of the scheduled duration', async () => {
    expect(await missedCheckout(reader(180) as never, record, now, rules)).toEqual({
      checkedOutAt: new Date(+start + 108 * 60000),
      reason: '60% of scheduled meeting #5',
    });
  });
  it('caps the calculated end at the current instant', async () => {
    expect(
      (await missedCheckout(reader(300) as never, record, new Date(+start + 150 * 60000), rules))
        .checkedOutAt,
    ).toEqual(new Date(+start + 150 * 60000));
  });
  it('falls back to configured minutes without a matching meeting', async () => {
    expect((await missedCheckout(reader() as never, record, now, rules)).checkedOutAt).toEqual(
      new Date(+start + 35 * 60000),
    );
  });
  it('skips schedule lookup for fixed credit', async () => {
    const db = reader(180);
    expect(
      (await missedCheckout(db as never, record, now, defaultCreditRules)).checkedOutAt,
    ).toEqual(new Date(+start + 90 * 60000));
    expect(db.select).not.toHaveBeenCalled();
  });
});

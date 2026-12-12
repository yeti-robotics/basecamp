import { describe, expect, it, vi } from 'vitest';
import type { OutreachService } from './outreach.service.js';
import { RollService } from './roll.service.js';

const session = {
  id: 44,
  season_id: 1,
  status: 'scheduled',
  starts_at: new Date('2026-11-02T20:00:00Z'),
  ends_at: new Date('2026-11-02T22:00:00Z'),
  outreach_capacity: 1,
  held_at: null,
  impact_notes: null,
};
const during = new Date('2026-11-02T21:00:00Z');
const present = { userId: 'member', outcome: 'present' };

function setup(outcome: string | null, now = session.ends_at) {
  const tx = {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn(async () => [{ userId: 'member', outcome }]),
  };
  const outreach = {
    transaction: (operation: (db: typeof tx, at: Date) => unknown) => operation(tx, now),
    requireStaff: async () => ({ id: 1 }),
    opportunity: async () => session,
  };
  const roll = new RollService(outreach as unknown as OutreachService);
  return (input: unknown) => roll.save('mentor', session.id, input);
}

describe('outreach roll call', () => {
  it('rejects hours when the caller only chose to record attendance', async () => {
    const save = setup('present');
    await expect(
      save({ marks: [{ ...present, checkedInAt: during.toISOString() }] }),
    ).rejects.toThrow('approve');
  });

  it('protects an unmarked volunteer’s reserved spot from a substitute', async () => {
    await expect(
      setup(null)({ marks: [{ userId: 'guest', substitute: true, outcome: 'present' }] }),
    ).rejects.toThrow('capacity');
  });

  it('requires a reason to clear a previous mark', async () => {
    await expect(
      setup('present')({ marks: [{ userId: 'member', outcome: null }] }),
    ).rejects.toThrow('reason');
  });

  it('keeps approval and impact reporting closed during a session', async () => {
    const save = setup('present', during);
    await expect(save({ marks: [present], approve: true })).rejects.toThrow('after the session');
    await expect(save({ marks: [], held: true, impactNotes: 'Demo' })).rejects.toThrow(
      'after the session',
    );
  });

  it('rejects conflicting marks for one participant', async () => {
    await expect(
      setup(null)({ marks: [present, { ...present, outcome: 'absent' }] }),
    ).rejects.toThrow('one mark');
  });
});

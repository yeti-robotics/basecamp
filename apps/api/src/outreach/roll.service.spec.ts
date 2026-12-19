import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutreachService } from './outreach.service.js';
import { reverseOutreachCredit, writeOutreachCredit } from './outreach-credit.js';
import { RollService } from './roll.service.js';

vi.mock('./outreach-credit.js', () => ({
  writeOutreachCredit: vi.fn(),
  reverseOutreachCredit: vi.fn(),
}));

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

const substitute = { userId: 'guest', substitute: true, outcome: 'present' };
const absent = { userId: 'member', outcome: 'absent' };
const credited = {
  attendanceId: 91,
  checkedInAt: session.starts_at,
  checkedOutAt: session.ends_at,
};

function setup(outcome: string | null, now = session.ends_at, credit?: typeof credited) {
  const tx = {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockResolvedValue([{ userId: 'member', outcome, ...credit }]),
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    onConflictDoUpdate: vi.fn(),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
  };
  const outreach = {
    transaction: (operation: (db: typeof tx, at: Date) => unknown) => operation(tx, now),
    requireStaff: vi.fn().mockResolvedValue({ id: 1 }),
    role: vi.fn().mockResolvedValue('student_leader'),
    eligibleStudents: vi.fn().mockResolvedValue([{ id: 'member' }, { id: 'guest' }]),
    opportunity: async () => session,
  };
  const roll = new RollService(outreach as unknown as OutreachService);
  const save = (input: unknown) => roll.save('mentor', session.id, input);
  const sheet = () => roll.sheet('mentor', session.id);
  return { save, sheet, outreach, tx };
}

describe('outreach roll call', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns history and offers only unregistered volunteers as substitutes', async () => {
    const { sheet, tx, save } = setup(null);
    const history = [{ actorName: 'Mentor', reason: 'Correction' }];
    tx.orderBy
      .mockResolvedValueOnce([{ userId: 'member', outcome: null }])
      .mockResolvedValueOnce(history);
    const result = await sheet();
    expect(result).toMatchObject({
      participants: [{ userId: 'member', outcome: null }],
      eligible: [{ id: 'guest' }],
      held: false,
      history,
    });
    tx.orderBy.mockResolvedValueOnce([present]);
    await expect(save({ version: result.version, marks: [absent] })).rejects.toThrow(
      'Attendance changed',
    );
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('fills a seat released in the same save and credits only the substitute', async () => {
    const { save, tx } = setup(null);
    await save({
      marks: [substitute, absent],
      approve: true,
      held: true,
      impactNotes: ' Robotics demo ',
    });
    expect(tx.values).toHaveBeenCalledWith(
      expect.objectContaining({
        event_id: session.id,
        user_id: 'guest',
        registration_source: 'substitute',
        membership_id: null,
      }),
    );
    expect(tx.onConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        set: expect.objectContaining({ withdrawn_at: null, registration_source: 'substitute' }),
      }),
    );
    expect(writeOutreachCredit).toHaveBeenCalledExactlyOnceWith(
      tx,
      'mentor',
      'guest',
      session,
      session.ends_at,
      {
        checkedInAt: session.starts_at.toISOString(),
        checkedOutAt: session.ends_at.toISOString(),
        reason: 'Session attendance',
      },
      false,
    );
    expect(tx.set).toHaveBeenCalledWith({
      held_at: session.ends_at,
      impact_notes: 'Robotics demo',
      updated_at: session.ends_at,
    });
  });

  it('does not offer or accept substitutes from a different season', async () => {
    const { save, sheet, outreach } = setup(null);
    outreach.requireStaff.mockResolvedValue({ id: 2 });
    expect((await sheet()).eligible).toEqual([]);
    expect(outreach.eligibleStudents).not.toHaveBeenCalled();
    await expect(save({ marks: [substitute, absent] })).rejects.toThrow('current season');
  });

  it('requires an explicit substitute flag and active student role for new volunteers', async () => {
    const { save, outreach, tx } = setup(null);
    outreach.role.mockResolvedValue('mentor');
    await expect(save({ marks: [{ ...substitute, substitute: false }] })).rejects.toThrow(
      'registered volunteers',
    );
    await expect(save({ marks: [substitute, absent] })).rejects.toThrow('active students');
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('reverses approved hours and audits the correction when excusing a volunteer', async () => {
    const { save, tx } = setup('present', session.ends_at, credited);
    await save({
      marks: [{ ...absent, outcome: 'excused', note: ' Sick ' }],
      reason: 'Roster error',
    });
    expect(reverseOutreachCredit).toHaveBeenCalledExactlyOnceWith(tx, 'mentor', 91, 'Roster error');
    expect(tx.set).toHaveBeenCalledWith(
      expect.objectContaining({ attendance_id: null, attendance_outcome: 'excused' }),
    );
    expect(tx.values).toHaveBeenCalledWith({
      event_id: session.id,
      actor_user_id: 'mentor',
      user_id: 'member',
      before: { outcome: 'present', note: null },
      after: { outcome: 'excused', note: 'Sick' },
      reason: 'Roster error',
    });
  });

  it('leaves existing credit alone unless corrected times have a reason', async () => {
    const { save, tx } = setup('present', session.ends_at, credited);
    await save({ marks: [present], approve: true });
    const correction = {
      marks: [{ ...present, checkedInAt: during.toISOString() }],
      approve: true,
    };
    await expect(save(correction)).rejects.toThrow('reason for correcting hours');
    expect(writeOutreachCredit).not.toHaveBeenCalled();
    await save({ ...correction, reason: 'Late arrival' });
    expect(writeOutreachCredit).toHaveBeenCalledExactlyOnceWith(
      tx,
      'mentor',
      'member',
      session,
      session.ends_at,
      {
        checkedInAt: during.toISOString(),
        checkedOutAt: session.ends_at.toISOString(),
        reason: 'Late arrival',
      },
      true,
    );
  });

  it('rejects invalid outcomes, future sessions and impact without a held session', async () => {
    const { save } = setup(null);
    await expect(save({ marks: [{ ...present, outcome: 'unknown' }] })).rejects.toThrow(
      'Check the attendance',
    );
    await expect(setup(null, new Date(0)).save({ marks: [present] })).rejects.toThrow('started');
    await expect(save({ marks: [], impactNotes: 'Demo' })).rejects.toThrow('Confirm');
  });

  it('rejects hours when the caller only chose to record attendance', async () => {
    const { save } = setup('present');
    await expect(
      save({ marks: [{ ...present, checkedInAt: during.toISOString() }] }),
    ).rejects.toThrow('approve');
  });

  it('protects an unmarked volunteer’s reserved spot from a substitute', async () => {
    await expect(
      setup(null).save({ marks: [{ userId: 'guest', substitute: true, outcome: 'present' }] }),
    ).rejects.toThrow('capacity');
  });

  it('requires a reason to clear a previous mark', async () => {
    await expect(
      setup('present').save({ marks: [{ userId: 'member', outcome: null }] }),
    ).rejects.toThrow('reason');
  });

  it('keeps approval and impact reporting closed during a session', async () => {
    const { save } = setup('present', during);
    await expect(save({ marks: [present], approve: true })).rejects.toThrow('after the session');
    await expect(save({ marks: [], held: true, impactNotes: 'Demo' })).rejects.toThrow(
      'after the session',
    );
  });

  it('rejects conflicting marks for one participant', async () => {
    await expect(
      setup(null).save({ marks: [present, { ...present, outcome: 'absent' }] }),
    ).rejects.toThrow('one mark');
  });
});

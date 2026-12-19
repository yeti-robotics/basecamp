import { describe, expect, it, vi } from 'vitest';
import type { events } from '../database/schema/events.js';
import { reverseOutreachCredit, writeOutreachCredit } from './outreach-credit.js';

const start = new Date('2026-11-01T12:00:00Z');
const end = new Date('2026-11-01T15:00:00Z');
const now = new Date('2026-11-02T15:00:00Z');
const event = {
  id: 4,
  starts_at: start,
  ends_at: end,
  status: 'scheduled',
} as typeof events.$inferSelect;
const input = {
  checkedInAt: start.toISOString(),
  checkedOutAt: end.toISOString(),
  reason: 'Verified',
};
const record = {
  id: 9,
  user_id: 'student',
  event_id: 4,
  checked_in_at: start,
  checked_out_at: end,
  category: 'outreach',
  status: 'manual',
};

function setup(...selected: object[][]) {
  const insertValues = vi.fn().mockReturnValue({
    returning: vi.fn(async () => [record]),
  });
  const update = vi.fn().mockReturnValue({
    set: vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({ returning: vi.fn(async () => [record]) }),
    }),
  });
  const tx = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => {
          const rows = selected.shift() ?? [];
          return Object.assign(Promise.resolve(rows), { limit: () => Promise.resolve(rows) });
        }),
      })),
    })),
    insert: vi.fn().mockReturnValue({ values: insertValues }),
    update,
  };
  return { tx: tx as unknown as Parameters<typeof writeOutreachCredit>[0], insertValues, update };
}

describe('outreach credit', () => {
  it('records completed participation with an audit reason', async () => {
    const { tx, insertValues, update } = setup([{ attendance_id: null }], []);
    await expect(
      writeOutreachCredit(tx, 'mentor', 'student', event, now, input, false),
    ).resolves.toEqual({ attendanceId: 9 });
    expect(insertValues.mock.calls).toEqual([
      [expect.objectContaining({ category: 'outreach', status: 'manual' })],
      [expect.objectContaining({ after: { outcome: 'present', note: undefined } })],
      [expect.objectContaining({ action: 'record_created', reason: 'Verified' })],
    ]);
    expect(update).toHaveBeenCalledOnce();
  });

  it('returns the original credit on retry and audits a correction', async () => {
    const retry = setup([{ attendance_id: 9 }], [record]);
    await expect(
      writeOutreachCredit(retry.tx, 'mentor', 'student', event, now, input, false),
    ).resolves.toEqual({ attendanceId: 9 });
    expect(retry.insertValues).not.toHaveBeenCalled();

    const before = { ...record, checked_out_at: new Date('2026-11-01T13:00:00Z') };
    const { tx, insertValues } = setup([{ attendance_id: 9 }], [before], []);
    await expect(
      writeOutreachCredit(tx, 'mentor', 'student', event, now, input, true),
    ).resolves.toEqual({ attendanceId: 9 });
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'record_updated',
        before: expect.objectContaining({ checkedOutAt: before.checked_out_at.toISOString() }),
      }),
    );
  });

  it('requires a roll correction to credit an absent or excused volunteer', async () => {
    for (const attendance_outcome of ['absent', 'excused']) {
      const { tx } = setup([{ attendance_id: null, attendance_outcome }]);
      await expect(
        writeOutreachCredit(tx, 'mentor', 'student', event, now, input, false),
      ).rejects.toThrow('present');
    }
  });

  it('rejects unregistered participants, out-of-window times and duplicate records', async () => {
    await expect(
      writeOutreachCredit(setup([]).tx, 'mentor', 'student', event, now, input, false),
    ).rejects.toThrow('registration');
    await expect(
      writeOutreachCredit(setup().tx, 'mentor', 'student', event, start, input, false),
    ).rejects.toThrow('after the opportunity');
    await expect(
      writeOutreachCredit(
        setup().tx,
        'mentor',
        'student',
        event,
        now,
        { ...input, checkedOutAt: now.toISOString() },
        false,
      ),
    ).rejects.toThrow('within');
    await expect(
      writeOutreachCredit(
        setup([{ attendance_id: null }], [record]).tx,
        'mentor',
        'student',
        event,
        now,
        input,
        false,
      ),
    ).rejects.toThrow('already exists');
  });
});

describe('reversing credit after an attendance correction', () => {
  it('zeros the recorded duration and audits the original and corrected times', async () => {
    const { tx, update, insertValues } = setup([record]);
    const set = vi.fn();
    update.mockReturnValue({ set });
    set.mockReturnValue({
      where: () => ({ returning: async () => [{ ...record, checked_out_at: start }] }),
    });
    await reverseOutreachCredit(tx, 'mentor', 9, 'Marked absent');
    expect(set).toHaveBeenCalledWith({ checked_out_at: start });
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        attendance_id: 9,
        actor_user_id: 'mentor',
        subject_user_id: 'student',
        reason: 'Marked absent',
        before: expect.objectContaining({ checkedOutAt: end.toISOString() }),
        after: expect.objectContaining({ checkedOutAt: start.toISOString() }),
      }),
    );
  });

  it.each([null, { ...record, category: 'meeting' }, { ...record, status: 'checked_out' }])(
    'protects missing, meeting and non-manual records (case %#)',
    async (row) => {
      const { tx, update, insertValues } = setup(row ? [row] : []);
      await expect(reverseOutreachCredit(tx, 'mentor', 9, 'Marked absent')).rejects.toThrow(
        'Could not reverse',
      );
      expect(update).not.toHaveBeenCalled();
      expect(insertValues).not.toHaveBeenCalled();
    },
  );
});

describe('duration-only outreach', () => {
  const historical = { ...record, checked_out_at: start, credited_seconds: 3600 };

  it('clears seconds when a timed correction replaces an imported total', async () => {
    const { tx, update, insertValues } = setup([{ attendance_id: 9 }], [historical], []);
    await writeOutreachCredit(tx, 'mentor', 'student', event, now, input, true);
    expect(update.mock.results[0].value.set).toHaveBeenCalledWith({
      checked_in_at: start,
      checked_out_at: end,
      credited_seconds: null,
    });
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        before: expect.objectContaining({ creditedSeconds: 3600 }),
      }),
    );
  });

  it('clears the total when reversing a historical credit', async () => {
    const { tx, update } = setup([historical]);
    await reverseOutreachCredit(tx, 'mentor', 9, 'Duplicate entry');
    expect(update.mock.results[0].value.set).toHaveBeenCalledWith({
      checked_out_at: start,
      credited_seconds: null,
    });
  });

  it('does not reuse an unlinked historical credit as a reversal', async () => {
    const { tx } = setup([{ attendance_id: null }], [historical]);
    await expect(
      writeOutreachCredit(tx, 'mentor', 'student', event, now, input, false),
    ).rejects.toThrow('already exists');
  });
});

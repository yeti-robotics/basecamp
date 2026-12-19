import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { outreachSwaps } from '../database/schema/index.js';
import type { OutreachService } from './outreach.service.js';
import { ProgramsService } from './programs.service.js';

const season = { id: 1, starts_on: '2027-01-01', ends_on: '2027-12-31' };
const now = new Date('2027-03-01T12:00:00Z');
const program = {
  name: 'Robot club',
  partnerName: 'Central',
  location: 'Gym',
  type: 'school',
  peopleReached: 24,
  status: 'active',
};
const dates = ['2027-03-10', '2027-03-17'];
const range = { startsOn: dates[0], endsOn: dates[1] };
const schedule = {
  ...range,
  days: [3],
  intervalWeeks: 1,
  startsAt: '15:00',
  endsAt: '17:00',
  leadMinutes: 60,
  capacity: 1,
  location: program.location,
};
const first = {
  id: 10,
  outreach_schedule_id: 5,
  starts_at: new Date('2027-03-10T20:00:00Z'),
  ends_at: new Date('2027-03-10T22:00:00Z'),
  registration_closes_at: new Date('2027-03-10T19:00:00Z'),
  outreach_capacity: 1,
  status: 'scheduled',
};
const second = {
  ...first,
  id: 11,
  starts_at: new Date('2027-03-17T19:00:00Z'),
  ends_at: new Date('2027-03-17T21:00:00Z'),
  registration_closes_at: new Date('2027-03-17T18:00:00Z'),
};
const volunteer = { ...range, userId: 'sam', role: 'regular' };

function setup(...results: object[][]) {
  const tx = {
    select: vi.fn(() =>
      Object.assign(Promise.resolve(results.shift() ?? []), {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        groupBy: vi.fn().mockReturnThis(),
        having: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
      }),
    ),
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    returning: vi.fn(async (): Promise<object[]> => [{ id: 5 }]),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    where: vi.fn(),
  };
  const outreach = {
    transaction: (action: (db: typeof tx, at: Date) => unknown) => action(tx, now),
    timeZone: () => 'America/New_York',
    currentSeason: async () => season,
    requireStaff: vi.fn(async () => season),
    role: async (_db: unknown, id: string) =>
      id === 'staff' ? 'mentor' : id === 'sam' ? 'student' : undefined,
    eligibleStudents: vi.fn(async () => [{ id: 'sam' }, { id: 'lee' }]),
  };
  const service = new ProgramsService(
    { db: tx } as unknown as DatabaseService,
    outreach as unknown as OutreachService,
  );
  return { service, tx, outreach };
}

describe('outreach program directory', () => {
  it('limits rosters and attendance to staff and denies visitors the directory', async () => {
    const roster = [{ ...volunteer, programId: 2 }];
    const marks = [{ eventId: 10, userId: 'sam', outcome: 'present' }];
    const { service, outreach } = setup([program], [program], roster, marks);
    await expect(service.list('visitor')).resolves.toMatchObject({ season: null, programs: [] });
    await expect(service.list('sam')).resolves.toMatchObject({
      programs: [program],
      students: [],
      memberships: [],
      marks: [],
    });
    expect(outreach.eligibleStudents).not.toHaveBeenCalled();
    await expect(service.list('staff')).resolves.toMatchObject({
      programs: [program],
      memberships: roster,
      marks,
    });
  });

  it('saves reach once on the program and permits an explicit correction to zero', async () => {
    const { service, tx, outreach } = setup([program]);
    await expect(service.save('staff', { ...program, leadUserId: 'staff' })).resolves.toEqual({
      id: 5,
    });
    expect(outreach.requireStaff).toHaveBeenCalledWith(tx, 'staff', now);
    expect(tx.values).toHaveBeenCalledWith(
      expect.objectContaining({ people_reached: 24, created_by: 'staff', lead_user_id: 'staff' }),
    );
    await service.save('staff', { ...program, peopleReached: 0 }, 5);
    expect(tx.set).toHaveBeenCalledWith(
      expect.objectContaining({ people_reached: 0, updated_at: now }),
    );
  });

  it('rejects negative reach and student program leads before writing', async () => {
    const { service, tx } = setup();
    await expect(service.save('staff', { ...program, peopleReached: -1 })).rejects.toThrow(
      'peopleReached',
    );
    await expect(service.save('staff', { ...program, leadUserId: 'sam' })).rejects.toThrow(
      'active mentor',
    );
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('expires pending offers when swaps are switched off', async () => {
    const { service, tx } = setup([{ ...program, allow_swaps: true }]);
    await service.save('staff', { ...program, allowSwaps: false }, 5);
    expect(tx.set).toHaveBeenCalledWith(expect.objectContaining({ allow_swaps: false }));
    expect(tx.update).toHaveBeenCalledWith(outreachSwaps);
    expect(tx.set).toHaveBeenCalledWith({ status: 'expired', resolved_at: now });
  });
});

describe('publishing recurring outreach', () => {
  const member = { id: 7, userId: 'sam', start: dates[1], end: dates[1] };
  it('previews without writing, then enrolls eligible members only within their dates', async () => {
    const roster = [member, { ...member, userId: 'inactive' }];
    const { service, tx } = setup([program], [], roster, [program], [], roster);
    await expect(service.schedule('staff', 2, schedule, true)).resolves.toEqual({
      dates,
      published: 0,
    });
    expect(tx.insert).not.toHaveBeenCalled();
    tx.returning
      .mockResolvedValueOnce([{ id: 5 }])
      .mockResolvedValueOnce(
        [second, first].map((event) => ({ id: event.id, start: event.starts_at })),
      );
    await expect(service.schedule('staff', 2, schedule, false)).resolves.toEqual({
      dates,
      scheduleId: 5,
      published: 2,
    });
    expect(tx.values).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ program_id: 2, timezone: 'America/New_York' }),
    );
    expect(tx.values).toHaveBeenNthCalledWith(
      2,
      [first, second].map(({ starts_at, registration_closes_at }) =>
        expect.objectContaining({ starts_at, registration_closes_at, outreach_schedule_id: 5 }),
      ),
    );
    expect(tx.values).toHaveBeenNthCalledWith(3, [
      { event_id: 11, user_id: 'sam', membership_id: 7, registration_source: 'roster' },
    ]);
    expect(tx.insert).toHaveBeenCalledTimes(3);
  });

  it('keeps moved and cancelled slots reserved on retry and rejects a changed schedule', async () => {
    const prior = [
      { ...first, original_starts_at: first.starts_at, starts_at: second.starts_at },
      { ...second, status: 'cancelled' },
    ];
    const series = [
      {
        capacity: 1,
        location: 'Gym',
        local_end_time: '17:00',
        registration_lead_minutes: 60,
        supervisor_user_id: null,
      },
    ];
    const { service, tx } = setup([program], prior, series, [program], prior, series);
    await expect(service.schedule('staff', 2, schedule, false)).resolves.toEqual({
      dates,
      scheduleId: 5,
      published: 0,
    });
    await expect(service.schedule('staff', 2, { ...schedule, capacity: 3 }, false)).rejects.toThrow(
      'already exists',
    );
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('checks overlapping time ranges and regular volunteer capacity even in preview', async () => {
    const { service } = setup(
      [program],
      [first],
      [program],
      [],
      [member, { ...member, userId: 'lee' }],
    );
    await expect(
      service.schedule('staff', 2, { ...schedule, startsAt: '15:30' }, true),
    ).rejects.toThrow('already exists');
    await expect(service.schedule('staff', 2, schedule, true)).rejects.toThrow(
      'regular volunteers',
    );
  });
});

describe('standing volunteer commitments', () => {
  it('adds only missing regular assignments, preserving swaps and expiring competing offers', async () => {
    const { service, tx } = setup(
      [program],
      [],
      [first, second],
      [{ eventId: 10, total: 1, hasRecord: true }],
    );
    await expect(service.add('staff', 2, volunteer)).resolves.toEqual({ id: 5 });
    expect(tx.values).toHaveBeenLastCalledWith([
      {
        event_id: 11,
        user_id: 'sam',
        membership_id: 5,
        registration_source: 'roster',
        registered_at: now,
      },
    ]);
    expect(tx.update).toHaveBeenCalledWith(outreachSwaps);
    expect(tx.set).toHaveBeenCalledWith({ status: 'expired', resolved_at: now });
  });

  it('does not reserve spots for substitutes or drop commitments when membership ends', async () => {
    const { service, tx } = setup([program], [], [{ id: 5 }], [{ id: 5, ended_at: now }]);
    await service.add('staff', 2, { ...volunteer, role: 'substitute' });
    expect(tx.insert).toHaveBeenCalledTimes(1);
    await service.end('staff', 2, 5);
    await service.end('staff', 2, 5);
    expect(tx.set).toHaveBeenCalledExactlyOnceWith({ ended_at: now });
  });

  it('blocks enrollment with a full date or overlapping membership', async () => {
    const { service } = setup(
      [program],
      [],
      [first],
      [{ eventId: 10, total: 1, hasRecord: false }],
      [program],
      [volunteer],
    );
    await expect(service.add('staff', 2, volunteer)).rejects.toThrow('2027-03-10 is full');
    await expect(service.add('staff', 2, volunteer)).rejects.toThrow('already on the roster');
  });

  it('requires an active program, current student and dates inside the season', async () => {
    const { service, tx } = setup([], [{ status: 'paused' }], [program], [program]);
    await expect(service.add('staff', 2, volunteer)).rejects.toThrow('not found');
    await expect(service.add('staff', 2, volunteer)).rejects.toThrow('Activate');
    await expect(service.add('staff', 2, { ...volunteer, userId: 'staff' })).rejects.toThrow(
      'active student',
    );
    await expect(service.add('staff', 2, { ...volunteer, endsOn: '2028-01-01' })).rejects.toThrow(
      'current season',
    );
    expect(tx.insert).not.toHaveBeenCalled();
  });
});

describe('editing weekly sessions', () => {
  const one = { scope: 'one', cancel: false };
  it('moves a single session across daylight saving while preserving local time and signup lead', async () => {
    const { service, tx } = setup([first, second]);
    await service.change('staff', 2, 10, { ...one, date: '2027-03-18' });
    expect(tx.set).toHaveBeenCalledWith(
      expect.objectContaining({
        starts_at: new Date('2027-03-18T19:00:00Z'),
        ends_at: new Date('2027-03-18T21:00:00Z'),
        registration_closes_at: new Date('2027-03-18T18:00:00Z'),
        is_schedule_override: true,
      }),
    );
  });

  it('preserves individual overrides on bulk edits but includes them on cancellation', async () => {
    const sessions = [first, { ...second, is_schedule_override: true }];
    const { service, tx } = setup(sessions, sessions);
    await expect(
      service.change('staff', 2, 10, {
        scope: 'following',
        cancel: false,
        leadMinutes: 30,
        location: 'Library',
      }),
    ).resolves.toEqual({ affected: 1 });
    expect(tx.set).toHaveBeenCalledWith(
      expect.objectContaining({
        location: 'Library',
        registration_closes_at: new Date('2027-03-10T19:30:00Z'),
      }),
    );
    await expect(service.change('staff', 2, 10, { scope: 'all', cancel: true })).resolves.toEqual({
      affected: 2,
    });
    expect(tx.set).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'cancelled' }));
  });

  it('blocks overlaps, bulk date moves, past dates and capacity below existing signups', async () => {
    const { service, tx } = setup([first, second], [first], [first], [first], [{ id: 10 }]);
    await expect(service.change('staff', 2, 10, { ...one, date: dates[1] })).rejects.toThrow(
      'overlaps',
    );
    await expect(
      service.change('staff', 2, 10, { ...one, scope: 'all', date: dates[1] }),
    ).rejects.toThrow('one session');
    await expect(service.change('staff', 2, 10, { ...one, date: '2027-02-20' })).rejects.toThrow(
      'future',
    );
    await expect(service.change('staff', 2, 10, { ...one, capacity: 1 })).rejects.toThrow(
      'already registered',
    );
    expect(tx.update).not.toHaveBeenCalled();
  });
});

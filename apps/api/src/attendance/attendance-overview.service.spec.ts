import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AttendanceOverviewService, completedHours } from './attendance-overview.service.js';

vi.mock('../seasons/requirements.js', () => ({
  loadRules: async () => [
    { metric: 'outreach', audience: 'rookie', threshold: 5, enabled: true, operator: 'gte' },
    { metric: 'attendance', audience: 'member', threshold: 60, enabled: true, operator: 'gte' },
    { metric: 'attendance', audience: 'leadership', threshold: 85, enabled: true, operator: 'gte' },
  ],
  loadOverrides: async () => new Map([['user-1', true]]),
}));

describe('completedHours', () => {
  const start = new Date('2026-10-15T14:00:00Z');
  const end = new Date('2026-10-15T18:00:00Z');

  it('returns the duration of a completed session', () => {
    expect(
      completedHours(
        {
          id: 1,
          category: 'meeting',
          checkedInAt: start,
          checkedOutAt: new Date('2026-10-15T16:30:00Z'),
          name: null,
        },
        start,
        end,
      ),
    ).toBe(2.5);
  });

  it('clips session hours to the requested time range', () => {
    expect(
      completedHours(
        {
          id: 1,
          category: 'meeting',
          checkedInAt: new Date('2026-10-15T13:00:00Z'),
          checkedOutAt: new Date('2026-10-15T19:00:00Z'),
          name: null,
        },
        start,
        end,
      ),
    ).toBe(4);
  });

  it('counts no hours for an open session', () => {
    expect(
      completedHours(
        {
          id: 1,
          category: 'meeting',
          checkedInAt: start,
          checkedOutAt: null,
          name: null,
        },
        start,
        end,
      ),
    ).toBe(0);
  });
});
describe('AttendanceOverviewService.overview', () => {
  // Each query resolves to its rows whichever builder method ends the chain.
  function query(rows: unknown[]) {
    const builder = Object.assign(Promise.resolve(rows), {
      from: vi.fn(() => builder),
      leftJoin: vi.fn(() => builder),
      where: vi.fn((_condition: SQL) => builder),
      orderBy: vi.fn((..._columns: SQL[]) => builder),
      limit: vi.fn(() => builder),
    });
    return builder;
  }

  const db = { select: vi.fn() };
  const now = new Date('2026-11-09T23:00:00.000Z');
  const season = {
    id: 1,
    name: '2026–27',
    started_at: new Date('2026-05-15T04:00:00.000Z'),
    ended_at: new Date('2027-05-15T03:59:59.000Z'),
  };
  const membership = {
    role: 'student',
    student_experience: 'rookie',
    legacy_status: null,
    leadership_at_start: false,
  };
  const requirementRows = [
    { category: 'meeting', is_leader: false, required_hours: 26 },
    { category: 'meeting', is_leader: true, required_hours: 39 },
  ];
  const meetings = [
    {
      id: 1,
      startsAt: new Date('2026-11-03T21:30:00.000Z'),
      endsAt: new Date('2026-11-04T00:30:00.000Z'),
      required: true,
    },
    {
      id: 2,
      startsAt: new Date('2026-11-07T14:00:00.000Z'),
      endsAt: new Date('2026-11-07T18:00:00.000Z'),
      required: true,
    },
    {
      id: 3,
      startsAt: new Date('2026-11-10T21:30:00.000Z'),
      endsAt: new Date('2026-11-11T00:30:00.000Z'),
      required: true,
    },
  ];
  const records = [
    {
      id: 11,
      category: 'meeting',
      status: 'excused',
      eventId: 2,
      name: 'Saturday build',
      checkedInAt: new Date('2026-11-07T14:00:00.000Z'),
      checkedOutAt: new Date('2026-11-07T18:00:00.000Z'),
    },
    {
      id: 12,
      category: 'meeting',
      status: 'normal',
      eventId: 1,
      name: null,
      checkedInAt: new Date('2026-11-03T21:30:00.000Z'),
      checkedOutAt: new Date('2026-11-04T00:30:00.000Z'),
    },
    {
      id: 10,
      category: 'outreach',
      status: 'normal',
      eventId: null,
      name: null,
      checkedInAt: new Date('2026-11-01T16:00:00.000Z'),
      checkedOutAt: new Date('2026-11-01T18:00:00.000Z'),
    },
  ];

  function makeService() {
    return new AttendanceOverviewService({ db } as never);
  }

  function mockQueries(memberships: unknown[], requirements = requirementRows) {
    const meetingsQuery = query(meetings);
    const recordsQuery = query(records);
    db.select
      .mockReturnValueOnce(query([season]))
      .mockReturnValueOnce(recordsQuery)
      .mockReturnValueOnce(query(memberships))
      .mockReturnValueOnce(meetingsQuery)
      .mockReturnValueOnce(query(requirements));
    return { meetingsQuery, recordsQuery };
  }

  beforeEach(() => {
    db.select.mockReset();
  });

  it('returns empty progress when no season is active', async () => {
    db.select.mockReturnValueOnce(query([]));

    await expect(makeService().overview('user-1', now)).resolves.toEqual({
      season: null,
      hours: { meeting: 0, outreach: 0, total: 0 },
      requirements: null,
      eligibility: null,
      progress: null,
      recentActivity: [],
    });
  });

  it("compares a member's hours and meetings with what is expected so far", async () => {
    const { recordsQuery } = mockQueries([membership]);

    const overview = await makeService().overview('user-1', now);

    expect(overview.hours).toEqual({ meeting: 3, outreach: 2, total: 5 });
    expect(overview.requirements).toEqual({ meeting: 26, outreach: 5, track: 'member' });
    expect(overview.progress).toEqual({
      remainingSeconds: 0,
      completedMeetings: 2,
      attendedMeetings: 1,
      excusedMeetings: 1,
      missedMeetings: 0,
      completedMeetingHours: 7,
      scheduledMeetingHours: 10,
      expectedHours: { member: 1.8, leadership: 2.55 },
    });
    expect(overview.eligibility).toMatchObject({
      calculatedEligible: false,
      override: true,
      eligible: true,
      results: [
        { metric: 'outreach', actual: 2, threshold: 5, met: false },
        { metric: 'attendance', actual: 100, threshold: 60, met: true },
      ],
    });
    expect(overview.recentActivity).toMatchObject([
      { id: 11, name: 'Saturday build', status: 'excused', hours: 0 },
      { id: 12, name: 'Team meeting', hours: 3 },
      { id: 10, name: 'Outreach event', hours: 2 },
    ]);
    const order = recordsQuery.orderBy.mock.calls[0].map(
      (column) => new PgDialect().sqlToQuery(column).sql,
    );
    expect(order).toEqual(['"attendance"."checked_in_at" desc', '"attendance"."id" desc']);
  });

  it('keeps the member target for a student promoted during the season', async () => {
    mockQueries([{ ...membership, role: 'student_leader', leadership_at_start: false }]);
    const overview = await makeService().overview('user-1', now);
    expect(overview.requirements?.track).toBe('member');
  });

  it('measures Student Leaders against the leadership meeting target', async () => {
    mockQueries([{ ...membership, role: 'student_leader', leadership_at_start: true }]);

    const overview = await makeService().overview('user-1', now);

    expect(overview.requirements).toEqual({ meeting: 39, outreach: 5, track: 'leadership' });
    expect(overview.progress?.expectedHours.leadership).toBe(2.55);
  });

  it.each(['mentor', 'team_admin'] as const)(
    'does not assign student goals to %s',
    async (role) => {
      mockQueries([{ ...membership, role, student_experience: null }]);

      const overview = await makeService().overview('user-1', now);

      expect(overview.requirements).toEqual({ meeting: null, outreach: null, track: 'member' });
      expect(overview.eligibility).toBeNull();
      expect(overview.progress?.expectedHours).toEqual({ member: null, leadership: null });
      expect(db.select).toHaveBeenCalledTimes(4);
    },
  );

  it('limits required-meeting progress to scheduled events in the active season', async () => {
    const { meetingsQuery } = mockQueries([membership]);

    await makeService().overview('user-1', now);

    const condition = meetingsQuery.where.mock.calls[0]?.[0];
    if (!condition) throw new Error('Expected a required-meetings query condition');
    const compiled = new PgDialect().sqlToQuery(condition);
    expect(compiled.sql).toContain('"events"."season_id"');
    expect(compiled.sql).toContain('"events"."hour_category"');
    expect(compiled.sql).toContain('"events"."status"');
    expect(compiled.params).toEqual(expect.arrayContaining([season.id, 'meeting', 'scheduled']));
  });

  it('still counts meetings for someone without an active membership', async () => {
    db.select
      .mockReturnValueOnce(query([season]))
      .mockReturnValueOnce(query(records))
      .mockReturnValueOnce(query([]))
      .mockReturnValueOnce(query(meetings));

    const overview = await makeService().overview('user-1', now);

    expect(overview.requirements).toBeNull();
    expect(overview.progress).toMatchObject({
      completedMeetings: 2,
      expectedHours: { member: null, leadership: null },
    });
    expect(db.select).toHaveBeenCalledTimes(4);
  });
});

it('reports only the duration credit whose date marker is in range', () => {
  const marker = new Date('2026-10-15T04:00:00Z');
  const row = {
    id: 9,
    category: 'outreach' as const,
    name: null,
    checkedInAt: marker,
    checkedOutAt: marker,
    creditedSeconds: 8820,
  };
  expect(completedHours(row, marker, marker)).toBe(2.45);
  expect(completedHours(row, new Date(+marker + 1), new Date(+marker + 2))).toBe(0);
});

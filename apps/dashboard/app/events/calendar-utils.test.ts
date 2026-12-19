import { describe, expect, it } from 'vitest';
import type { TeamEvent } from '@/lib/events';
import {
  generateCalendarDays,
  getDaysInMonth,
  getFirstDayOfMonth,
  getTeamDateKey,
  groupEventsByDay,
} from './calendar-utils';

// A sample event that replaces real database data during testing.
const mockEvent: TeamEvent = {
  id: 1,
  seasonId: 1,
  seasonName: '2026-27',
  name: 'Build meeting',
  description: null,
  location: 'Robotics lab',
  startsAt: '2026-12-05T22:00:00.000Z',
  endsAt: '2026-12-06T01:00:00.000Z',
  eventType: 'meeting',
  hourCategory: 'meeting',
  status: 'scheduled',
};

describe('Calendar utilities', () => {
  // Verify that different months have the correct lengths.
  it('returns the correct number of days in a month', () => {
    expect(getDaysInMonth(2026, 11)).toBe(31);
    expect(getDaysInMonth(2026, 1)).toBe(28);
  });

  it('handles leap years', () => {
    expect(getDaysInMonth(2028, 1)).toBe(29);
  });

  it('returns the correct starting weekday', () => {
    expect(getFirstDayOfMonth(2026, 11)).toBe(2);
  });

  it('generates complete calendar weeks', () => {
    const days = generateCalendarDays(2026, 11);

    expect(days.length).toBe(35);
    expect(days.slice(0, 3)).toEqual([null, null, 1]);
    expect(days.length % 7).toBe(0);
  });

  it('includes every day of the month', () => {
    const days = generateCalendarDays(2026, 11);

    expect(days.filter((day) => day !== null)).toHaveLength(31);
  });

  // Although it is December 6 in UTC, it is still December 5
  // in North Carolina.
  it('converts UTC timestamps to Eastern Time', () => {
    expect(getTeamDateKey('2026-12-06T01:00:00.000Z')).toBe('2026-12-05');
  });

  it('handles daylight saving time', () => {
    expect(getTeamDateKey('2026-07-05T04:30:00.000Z')).toBe('2026-07-05');
  });

  it('returns events for the selected date', () => {
    expect(groupEventsByDay([mockEvent], 2026, 11)[5]).toEqual([mockEvent]);
  });

  it('does not place events on the wrong date', () => {
    expect(groupEventsByDay([mockEvent], 2026, 11)[6]).toEqual([]);
  });

  it('keeps cancelled events visible', () => {
    const cancelledEvent: TeamEvent = {
      ...mockEvent,
      status: 'cancelled',
    };

    expect(groupEventsByDay([cancelledEvent], 2026, 11)[5]).toEqual([cancelledEvent]);
  });

  it('includes events that span multiple days', () => {
    const overnightEvent: TeamEvent = {
      ...mockEvent,
      endsAt: '2026-12-06T07:00:00.000Z',
    };

    expect(groupEventsByDay([overnightEvent], 2026, 11)[6]).toEqual([overnightEvent]);
  });

  it('excludes the next day when an event ends at midnight', () => {
    const midnightEvent: TeamEvent = {
      ...mockEvent,
      endsAt: '2026-12-06T05:00:00.000Z',
    };

    expect(groupEventsByDay([midnightEvent], 2026, 11)[6]).toEqual([]);
  });

  it('clips cross-month events and preserves the order of overlapping events', () => {
    const spanning = {
      ...mockEvent,
      id: 2,
      startsAt: '2026-11-30T22:00:00Z',
      endsAt: '2027-01-01T07:00:00Z',
    };
    const days = groupEventsByDay([spanning, mockEvent], 2026, 11);
    expect(days[1]).toEqual([spanning]);
    expect(days[5]).toEqual([spanning, mockEvent]);
    expect(days[31]).toEqual([spanning]);
    expect(groupEventsByDay([spanning], 2027, 1).flat()).toEqual([]);
  });

  it('handles an empty event list', () => {
    expect(groupEventsByDay([], 2026, 11)[5]).toEqual([]);
  });
});

it('places an away event on the venue date and excludes its midnight end', () => {
  const away = {
    ...mockEvent,
    timeZone: 'America/Chicago',
    startsAt: '2026-12-06T05:30:00Z',
    endsAt: '2026-12-06T06:00:00Z',
  };
  expect(groupEventsByDay([away], 2026, 11)[5]).toEqual([away]);
  expect(groupEventsByDay([away], 2026, 11)[6]).toEqual([]);
  expect(groupEventsByDay([{ ...away, timeZone: null }], 2026, 11)[6]).toHaveLength(1);
});

it('uses the configured team day only for events without a venue zone', () => {
  const home = {
    ...mockEvent,
    timeZone: null,
    startsAt: '2026-12-06T06:30:00Z',
    endsAt: '2026-12-06T07:00:00Z',
  };
  const away = { ...home, timeZone: 'America/Chicago' };
  const days = groupEventsByDay([home, away], 2026, 11, 'America/Los_Angeles');
  expect(days[5]).toEqual([home]);
  expect(days[6]).toEqual([away]);
});

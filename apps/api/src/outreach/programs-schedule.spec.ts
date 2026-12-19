import { expect, it } from 'vitest';
import { planSessions } from './programs-schedule.js';

const season = { startsOn: '2027-03-01', endsOn: '2027-04-30' };
const schedule = {
  startsOn: '2027-03-03',
  endsOn: '2027-04-14',
  days: [3],
  startsAt: '15:00',
  endsAt: '17:00',
  intervalWeeks: 2 as const,
  breaks: [{ startsOn: '2027-03-17', endsOn: '2027-03-19', name: 'Spring break' }],
};

it('keeps alternate weeks anchored through school closures and Eastern daylight saving', () => {
  const sessions = planSessions(schedule, season, 'America/New_York');
  expect(sessions.map((session) => session.startsAt.toISOString())).toEqual([
    '2027-03-03T20:00:00.000Z',
    '2027-03-31T19:00:00.000Z',
    '2027-04-14T19:00:00.000Z',
  ]);
});

it('does not reject a nonexistent local time when the clock changes in an off week', () => {
  const sessions = planSessions(
    {
      ...schedule,
      startsOn: '2027-03-07',
      endsOn: '2027-03-21',
      days: [0],
      startsAt: '02:30',
      endsAt: '04:00',
      breaks: [],
    },
    season,
    'America/New_York',
  );
  expect(sessions.map((session) => session.startsAt.toISOString())).toEqual([
    '2027-03-07T07:30:00.000Z',
    '2027-03-21T06:30:00.000Z',
  ]);
});

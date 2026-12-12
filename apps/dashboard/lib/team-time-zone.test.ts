import { expect, it } from 'vitest';
import { dateFormatterByZone } from './team-time-zone';

it('reuses a formatter without mixing up the team and venue dates', () => {
  const calendarDate = dateFormatterByZone('sv-SE');
  const team = calendarDate('America/New_York');
  const venue = calendarDate('America/Chicago');
  const instant = new Date('2027-04-11T04:30:00Z');

  expect(team.format(instant)).toBe('2027-04-11');
  expect(venue.format(instant)).toBe('2027-04-10');
  expect(calendarDate('America/New_York')).toBe(team);
  expect(calendarDate('America/Chicago')).toBe(venue);
});

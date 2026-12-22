import { expect, it } from 'vitest';
import { teamTimeToIso, toLocalDateTimeInput } from './dates';

it('converts venue wall times with the offset for the event date', () => {
  expect(teamTimeToIso('2027-01-10T09:00', 'America/Chicago')).toBe('2027-01-10T15:00:00.000Z');
  expect(teamTimeToIso('2027-04-10T09:00', 'America/Chicago')).toBe('2027-04-10T14:00:00.000Z');
  expect(toLocalDateTimeInput('2027-04-10T14:00:00Z', 16, 'America/Chicago')).toBe(
    '2027-04-10T09:00',
  );
});
it('rejects skipped local times and chooses the first occurrence during fall-back', () => {
  expect(() => teamTimeToIso('2027-03-14T02:30', 'America/Chicago')).toThrow('skipped');
  expect(teamTimeToIso('2027-11-07T01:30', 'America/Chicago')).toBe('2027-11-07T06:30:00.000Z');
});

it('retains an existing second occurrence of a repeated minute when editing the title', () => {
  const original = '2027-11-07T07:30:12.345Z';
  expect(teamTimeToIso('2027-11-07T01:30', 'America/Chicago', original)).toBe(original);
});

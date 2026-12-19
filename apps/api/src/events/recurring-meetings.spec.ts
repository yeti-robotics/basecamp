import { describe, expect, it } from 'vitest';
import { expandMeetingSchedule } from './recurring-meetings.js';

const season = { startsOn: '2027-01-01', endsOn: '2027-05-31' };

describe('recurring meeting dates', () => {
  it('keeps the same Eastern time when daylight saving starts', () => {
    const { meetings } = expandMeetingSchedule(
      {
        periods: [
          {
            startsOn: '2027-03-07',
            endsOn: '2027-03-14',
            times: [{ days: [0], startsAt: '18:00', endsAt: '21:00' }],
          },
        ],
        breaks: [],
      },
      season,
      'America/New_York',
    );
    expect(
      meetings.map((meeting) => [meeting.startsAt.toISOString(), meeting.endsAt.toISOString()]),
    ).toEqual([
      ['2027-03-07T23:00:00.000Z', '2027-03-08T02:00:00.000Z'],
      ['2027-03-14T22:00:00.000Z', '2027-03-15T01:00:00.000Z'],
    ]);
  });

  it('rejects a meeting time skipped by the clock change', () => {
    expect(() =>
      expandMeetingSchedule(
        {
          periods: [
            {
              startsOn: '2027-03-14',
              endsOn: '2027-03-14',
              times: [{ days: [0], startsAt: '02:30', endsAt: '04:00' }],
            },
          ],
          breaks: [],
        },
        season,
        'America/New_York',
      ),
    ).toThrow('02:30 on 2027-03-14 is skipped by the America/New_York time change');
  });
});

it('expands meetings in the configured team zone even across the UTC date boundary', () => {
  const date = '2027-03-14';
  const { meetings } = expandMeetingSchedule(
    {
      periods: [
        {
          startsOn: date,
          endsOn: date,
          times: [{ days: [0], startsAt: '08:00', endsAt: '09:00' }],
        },
      ],
      breaks: [],
    },
    season,
    'Asia/Tokyo',
  );
  expect(meetings[0]?.startsAt.toISOString()).toBe('2027-03-13T23:00:00.000Z');
});

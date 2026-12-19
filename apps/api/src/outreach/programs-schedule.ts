import { expandMeetingSchedule } from '../events/recurring-meetings.js';

type Range = { startsOn: string; endsOn: string };
type Timing = Range & {
  days: number[];
  startsAt: string;
  endsAt: string;
  intervalWeeks: 1 | 2;
  breaks: (Range & { name: string })[];
};

export function planSessions(input: Timing, season: Range, timeZone: string) {
  const { startsOn, endsOn, days, startsAt, endsAt, breaks } = input;
  const plan = expandMeetingSchedule(
    {
      periods: [{ startsOn, endsOn, times: [{ days, startsAt, endsAt }] }],
      breaks,
    },
    season,
    timeZone,
    input.intervalWeeks,
  );
  return plan.meetings;
}

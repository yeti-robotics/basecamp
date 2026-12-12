import { BadRequestException } from '@nestjs/common';
import { localMidnightInTimeZone } from '../seasons/season-timezone.js';

type DateRange = { startsOn: string; endsOn: string };
type WeeklyTime = { days: number[]; startsAt: string; endsAt: string };
type Period = DateRange & { times: WeeklyTime[] };
type Break = DateRange & { name: string };
type Meeting = { date: string; startsAt: Date; endsAt: Date; period: number };

export type MeetingSchedule = {
  seasonId: number;
  name: string;
  location: string;
  periods: Period[];
  breaks: Break[];
};

const teamTimeZone = 'America/New_York';
const dayMs = 86_400_000;
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: teamTimeZone,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateRange(range: DateRange, season: DateRange, label: string) {
  if (!isDate(range?.startsOn) || !isDate(range.endsOn) || range.startsOn > range.endsOn) {
    throw new BadRequestException(`Choose a valid date range for ${label}`);
  }
  if (range.startsOn < season.startsOn || range.endsOn > season.endsOn) {
    throw new BadRequestException(`Keep ${label} within the season dates`);
  }
  if (Date.parse(range.endsOn) - Date.parse(range.startsOn) >= 366 * dayMs) {
    throw new BadRequestException(`Keep ${label} to 366 days or fewer`);
  }
}

function minutes(clockTime: string) {
  return Number(clockTime.slice(0, 2)) * 60 + Number(clockTime.slice(3));
}

function localTime(date: string, time: string, midnight: Date): Date {
  let instant = midnight.getTime() + minutes(time) * 60_000;
  const difference = minutes(time) - minutes(clock.format(instant));
  // Midnight and the meeting can have different offsets on a daylight saving change.
  if (difference) instant += (((difference + 720 + 1440) % 1440) - 720) * 60_000;
  if (clock.format(instant) !== time) {
    throw new BadRequestException(`${time} on ${date} is skipped by the Eastern time change`);
  }
  return new Date(instant);
}

export function expandMeetingSchedule(
  input: Partial<MeetingSchedule>,
  season: DateRange,
  intervalWeeks: 1 | 2 = 1,
) {
  if (!Array.isArray(input.periods) || input.periods.length < 1 || input.periods.length > 12) {
    throw new BadRequestException('Add between 1 and 12 schedule periods');
  }
  if (!Array.isArray(input.breaks) || input.breaks.length > 24) {
    throw new BadRequestException('Use up to 24 breaks');
  }
  const namedBreaks = input.breaks.map((item, index) => {
    validateRange(item, season, `break ${index + 1}`);
    if (typeof item.name !== 'string' || !item.name.trim() || item.name.length > 100) {
      throw new BadRequestException(`Enter a name of up to 100 characters for break ${index + 1}`);
    }
    return { startsOn: item.startsOn, endsOn: item.endsOn, name: item.name.trim() };
  });

  const breaks = Array.from(
    new Map(namedBreaks.map((item) => [JSON.stringify(item), item])).values(),
  );

  const meetings: Meeting[] = [];
  const timeFormat = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  for (const [index, period] of input.periods.entries()) {
    const label = `schedule period ${index + 1}`;
    validateRange(period, season, label);
    if (!Array.isArray(period.times) || !period.times.length || period.times.length > 14) {
      throw new BadRequestException(`Add between 1 and 14 weekly times to ${label}`);
    }
    const prior = input.periods.slice(0, index);
    if (prior.some((range) => range.startsOn <= period.endsOn && period.startsOn <= range.endsOn)) {
      throw new BadRequestException(`The dates for ${label} overlap another schedule period`);
    }
    for (const [timeIndex, time] of period.times.entries()) {
      const timeLabel = `weekly time ${timeIndex + 1} in ${label}`;
      if (
        !Array.isArray(time?.days) ||
        !time.days.length ||
        time.days.length > 7 ||
        !time.days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)
      ) {
        throw new BadRequestException(`Choose at least one day for ${timeLabel}`);
      }
      if (
        typeof time.startsAt !== 'string' ||
        typeof time.endsAt !== 'string' ||
        !timeFormat.test(time.startsAt) ||
        !timeFormat.test(time.endsAt) ||
        time.endsAt <= time.startsAt
      ) {
        throw new BadRequestException(`Choose an end time after the start time for ${timeLabel}`);
      }
    }

    const priorMeetingCount = meetings.length;
    let hasMatchingDay = false;
    const firstDay = Date.parse(period.startsOn);
    for (let day = firstDay; day <= Date.parse(period.endsOn); day += dayMs) {
      // Count local calendar weeks before applying breaks or resolving times across DST.
      if (Math.floor((day - firstDay) / (7 * dayMs)) % intervalWeeks !== 0) continue;
      const date = new Date(day);
      const times = period.times.filter((time) => time.days.includes(date.getUTCDay()));
      if (!times.length) continue;
      hasMatchingDay = true;
      const dateKey = date.toISOString().slice(0, 10);
      if (breaks.some((item) => item.startsOn <= dateKey && dateKey <= item.endsOn)) continue;
      const midnight = localMidnightInTimeZone(dateKey, teamTimeZone);
      for (const time of times) {
        meetings.push({
          date: dateKey,
          startsAt: localTime(dateKey, time.startsAt, midnight),
          endsAt: localTime(dateKey, time.endsAt, midnight),
          period: index + 1,
        });
        if (meetings.length > 750) {
          throw new BadRequestException('Publish up to 750 meetings at a time');
        }
      }
    }
    if (!hasMatchingDay) {
      throw new BadRequestException(
        `None of the selected days occur in ${label}. Change the period dates or choose different days.`,
      );
    }
    if (meetings.length === priorMeetingCount) {
      throw new BadRequestException(
        `All meeting dates in ${label} fall during breaks. Adjust the break or schedule period.`,
      );
    }
  }
  meetings.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  if (
    meetings.some((meeting, index) => index > 0 && meetings[index - 1]!.endsAt > meeting.startsAt)
  ) {
    throw new BadRequestException(
      'Weekly times overlap. Adjust the hours or the days they repeat.',
    );
  }
  return { breaks, meetings };
}

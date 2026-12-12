import type { TeamEvent } from '@repo/contracts/events';
import { TEAM_TIME_ZONE } from '@/lib/team-time-zone';

export const eventLabels: Record<TeamEvent['eventType'], string> = {
  meeting: 'Meeting',
  extra_meeting: 'Extra meeting',
  outreach: 'Outreach',
  other: 'Other',
};

export const hourLabels: Record<TeamEvent['hourCategory'], string> = {
  meeting: 'Meeting hours',
  outreach: 'Outreach hours',
  none: 'No hours',
};

const dateFormatter = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

export function getDaysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

export function getFirstDayOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 1)).getUTCDay();
}

export function generateCalendarDays(year: number, month: number) {
  const total = getDaysInMonth(year, month);
  const offset = getFirstDayOfMonth(year, month);
  const weeks = Math.ceil((offset + total) / 7);
  return Array.from({ length: weeks * 7 }, (_, index) => {
    const day = index - offset + 1;
    return day < 1 || day > total ? null : day;
  });
}

const teamDates = dateFormatter(TEAM_TIME_ZONE);
export function getTeamDateKey(timestamp: string | number, formatter = teamDates) {
  const parts = formatter.formatToParts(new Date(timestamp));
  const part = (type: string) => {
    const value = parts.find((entry) => entry.type === type)?.value;
    if (!value) throw new RangeError(`Missing calendar ${type}`);
    return value;
  };
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}

// Bucket by one-based day, clipping long events to the visible month. The end is exclusive.
export function groupEventsByDay(events: TeamEvent[], year: number, month: number) {
  const last = getDaysInMonth(year, month);
  const days = Array.from({ length: last + 1 }, (): TeamEvent[] => []);
  const prefix = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-`;
  for (const event of events) {
    const formatter = event.timeZone ? dateFormatter(event.timeZone) : teamDates;
    const start = getTeamDateKey(event.startsAt, formatter);
    if (start > `${prefix}${last}`) continue;
    const end = getTeamDateKey(Date.parse(event.endsAt) - 1, formatter);
    if (end < prefix) continue;
    const firstDay = start.startsWith(prefix) ? Number(start.slice(-2)) : 1;
    const lastDay = end.startsWith(prefix) ? Number(end.slice(-2)) : last;
    for (let day = firstDay; day <= lastDay; day++) days[day]!.push(event);
  }
  return days;
}

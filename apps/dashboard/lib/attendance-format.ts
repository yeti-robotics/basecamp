import { TEAM_TIME_ZONE } from '@/lib/team-time-zone';

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const timeZone = TEAM_TIME_ZONE;

export const attendanceDay = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone });
export const attendanceTime = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone });

export function durationParts(milliseconds: number) {
  const totalMinutes = Math.max(0, Math.round(milliseconds / minuteMs));
  const hours = Math.floor(totalMinutes / 60);
  return {
    hours,
    minutes: totalMinutes % 60,
    lessThanMinute: milliseconds > 0 && totalMinutes === 0,
  };
}

export function formatDuration(milliseconds: number, zeroUnit = 'min') {
  const { hours, minutes, lessThanMinute } = durationParts(milliseconds);
  if (lessThanMinute) return '<1 min';
  if (hours && minutes) return `${hours} h ${minutes} min`;
  if (hours) return `${hours} h`;
  return minutes ? `${minutes} min` : `0 ${zeroUnit}`;
}

export function formatAttendanceHours(hours: number) {
  return formatDuration(hours * hourMs, 'h');
}

export function formatBehind(hours: number, unit: 'h' | 'hrs' = 'h') {
  const seconds = Math.round(hours * 3600);
  if (seconds < 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'} behind`;
  return `${unit === 'hrs' ? hours.toFixed(2) : Number(hours.toFixed(2))} ${unit} behind`;
}

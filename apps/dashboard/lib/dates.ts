import { Temporal } from '@js-temporal/polyfill';
import { TEAM_TIME_ZONE } from './team-time-zone';

const dateOnlyLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

export function formatDateOnly(value: string) {
  return dateOnlyLabel.format(new Date(`${value}T12:00:00.000Z`));
}

export function toLocalDateTimeInput(iso: string, precision = 16, timeZone = TEAM_TIME_ZONE) {
  return Temporal.Instant.from(iso)
    .toZonedDateTimeISO(timeZone)
    .toPlainDateTime()
    .toString({ smallestUnit: 'millisecond' })
    .slice(0, precision);
}

export function teamTimeToIso(value: string, timeZone = TEAM_TIME_ZONE, original?: string) {
  // Editing another field must preserve seconds and the second occurrence of a repeated hour.
  if (original && toLocalDateTimeInput(original, value.length, timeZone) === value) {
    return new Date(original).toISOString();
  }
  const local = Temporal.PlainDateTime.from(value);
  const zoned = local.toZonedDateTime(timeZone);
  if (!zoned.toPlainDateTime().equals(local)) {
    throw new Error(`This time is skipped by a clock change in ${timeZone}.`);
  }
  return new Date(zoned.epochMilliseconds).toISOString();
}

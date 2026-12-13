import { Temporal } from '@js-temporal/polyfill';

export function localDateInTimeZone(date: Date, timeZone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(date.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();
}

export function localMidnightInTimeZone(date: string, timeZone: string): Date {
  return new Date(Temporal.PlainDate.from(date).toZonedDateTime(timeZone).epochMilliseconds);
}

export function seasonBounds(startsOn: string, endsOn: string, zone: string) {
  const nextDay = Temporal.PlainDate.from(endsOn).add({ days: 1 }).toString();
  return {
    started_at: localMidnightInTimeZone(startsOn, zone),
    ended_at: localMidnightInTimeZone(nextDay, zone),
  };
}

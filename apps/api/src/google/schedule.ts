import { Temporal } from '@js-temporal/polyfill';
import type { GoogleSyncRequest } from '../database/schema/google.js';
import { isCurrentSeason } from '../seasons/season-dates.js';

type Season = { id: number; starts_on: string; ends_on: string };

export function schedule(
  now: Date,
  zone: string,
  lastAttemptDay: string | null,
  lastCoverageDay: string | null,
): GoogleSyncRequest | null {
  const local = Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO(zone);
  if (local.hour < 3 || local.toPlainDate().toString() === lastAttemptDay) return null;
  return lastCoverageDay ? 'daily' : 'all';
}

export function current(season: Season, today: string) {
  return isCurrentSeason({ startsOn: season.starts_on, endsOn: season.ends_on }, today);
}

export function exportSeasons<T extends Season>(
  seasons: T[],
  request: GoogleSyncRequest,
  today: string,
  lastCoverageDay: string | null,
) {
  if (request === 'all') return seasons;
  if (request !== 'daily') return seasons.filter((season) => season.id === request);
  // A failed rollover or a stopped server must not strand the outgoing season.
  return seasons.filter(
    (season) =>
      current(season, today) ||
      (lastCoverageDay && season.ends_on >= lastCoverageDay && season.ends_on < today),
  );
}

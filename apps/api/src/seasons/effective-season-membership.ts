import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../database/database.service.js';
import { season_memberships, seasons } from '../database/schema/index.js';
import { isCurrentSeason } from './season-dates.js';
import type { SeasonMembership } from './season-permissions.js';
import { localDateInTimeZone } from './season-timezone.js';

type SeasonReader = Pick<AppDatabase, 'select'>;

export async function authorizationSeasonIds(db: SeasonReader, timeZone: string, now?: Date) {
  const rows = await db
    .select({ id: seasons.id, startsOn: seasons.starts_on, endsOn: seasons.ends_on })
    .from(seasons)
    .orderBy(desc(seasons.starts_on));
  const localToday = localDateInTimeZone(now ?? new Date(), timeZone);
  const current = rows.find((season) => isCurrentSeason(season, localToday));
  const previous = rows.find((season) => season.endsOn < localToday);
  return {
    primaryId: (current ?? previous ?? rows.at(-1))?.id,
    fallbackId: current ? previous?.id : undefined,
  };
}

export async function effectiveSeasonMembership(
  db: SeasonReader,
  userId: string,
  seasonIds: Awaited<ReturnType<typeof authorizationSeasonIds>>,
): Promise<SeasonMembership | undefined> {
  async function membershipIn(seasonId: number) {
    const [membership] = await db
      .select({ role: season_memberships.role, state: season_memberships.state })
      .from(season_memberships)
      .where(
        and(eq(season_memberships.season_id, seasonId), eq(season_memberships.user_id, userId)),
      )
      .limit(1);
    return membership;
  }

  if (seasonIds.primaryId === undefined) return undefined;
  const membership = await membershipIn(seasonIds.primaryId);
  // An explicit assignment, including a removed member, takes precedence over last season.
  if (membership || seasonIds.fallbackId === undefined) return membership;
  return membershipIn(seasonIds.fallbackId);
}

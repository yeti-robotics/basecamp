import { and, desc, eq, gt, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type { DatabaseService } from '../database/database.service.js';
import { attendance } from '../database/schema/attendance.js';
import { events } from '../database/schema/events.js';
import { seasons } from '../database/schema/seasons.js';

export async function attendanceSeason(db: DatabaseService['db'], now: Date) {
  const [season] = await db
    .select()
    .from(seasons)
    .where(and(lte(seasons.started_at, now), gte(seasons.ended_at, now)))
    .orderBy(desc(seasons.started_at))
    .limit(1);
  return season;
}

export function groupByUser<T extends { userId: string | null }>(records: T[]) {
  const byUser = new Map<string, T[]>();
  for (const record of records) {
    if (record.userId === null) continue;
    const group = byUser.get(record.userId);
    if (group) group.push(record);
    else byUser.set(record.userId, [record]);
  }
  return byUser;
}

export function attendanceThroughDate(seasonStart: Date, now: Date) {
  return and(
    lte(attendance.checked_in_at, now),
    or(
      gt(attendance.checked_out_at, seasonStart),
      and(gt(attendance.credited_seconds, 0), gte(attendance.checked_in_at, seasonStart)),
      and(isNull(attendance.checked_out_at), gte(attendance.checked_in_at, seasonStart)),
    ),
  );
}

export function scheduledMeetingEvents(db: DatabaseService['db'], seasonId: number) {
  return db
    .select({
      id: events.id,
      startsAt: events.starts_at,
      endsAt: events.ends_at,
      required: sql<boolean>`${events.event_type} <> 'extra_meeting'`,
    })
    .from(events)
    .where(
      and(
        eq(events.season_id, seasonId),
        eq(events.hour_category, 'meeting'),
        eq(events.status, 'scheduled'),
      ),
    );
}

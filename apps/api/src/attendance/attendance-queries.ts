import { and, eq, gt, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type { DatabaseService } from '../database/database.service.js';
import { attendance } from '../database/schema/attendance.js';
import { events } from '../database/schema/events.js';

export function attendanceThroughDate(seasonStart: Date, now: Date) {
  return and(
    lte(attendance.checked_in_at, now),
    or(
      gt(attendance.checked_out_at, seasonStart),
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

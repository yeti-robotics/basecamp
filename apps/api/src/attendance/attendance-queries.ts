import type { AttendanceRecord } from '@repo/contracts/attendance';
import type { SQL } from 'drizzle-orm';
import { and, desc, eq, gt, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type { DatabaseService } from '../database/database.service.js';
import { attendance, attendanceAudit } from '../database/schema/attendance.js';
import { attendanceCreditRules } from '../database/schema/attendance-settings.js';
import { user } from '../database/schema/auth.js';
import { events } from '../database/schema/events.js';
import { seasons } from '../database/schema/seasons.js';
import { teamSettings } from '../database/schema/team-settings.js';
import { defaultTeamTimeZone } from '../database/team-time-zone.js';
import { MS_PER_HOUR } from './attendance.constants.js';
import { defaultCreditRules } from './attendance-credit.js';

// Retain reversed outreach credits for audit history, but omit them from activity and exports.
export const visibleAttendance = sql`(${attendance.credited_seconds} is not null or ${events.outreach_capacity} is null or ${attendance.checked_out_at} is distinct from ${attendance.checked_in_at})`;

export const attendanceDisplayName = sql<
  string | null
>`coalesce(nullif(trim(${user.preferredName}), ''), ${user.name})`;

export const attendanceRecordColumns = {
  id: attendance.id,
  userId: attendance.user_id,
  memberName: attendanceDisplayName,
  eventName: events.name,
  category: attendance.category,
  status: attendance.status,
  checkedInAt: attendance.checked_in_at,
  checkedOutAt: attendance.checked_out_at,
  creditedSeconds: attendance.credited_seconds,
  edited: sql<boolean>`exists (select 1 from ${attendanceAudit} where ${attendanceAudit.attendance_id} = ${attendance.id} and ${attendanceAudit.action} = 'record_updated')`,
};

export function recordedHours(
  checkedInAt: Date,
  checkedOutAt: Date | null,
  creditedSeconds: number | null,
): number {
  if (creditedSeconds != null) return creditedSeconds / 3600;
  if (!checkedOutAt) return 0;
  const hours = (checkedOutAt.getTime() - checkedInAt.getTime()) / MS_PER_HOUR;
  return Math.max(0, Math.round(hours * 100) / 100);
}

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

// Match isStaleSession before applying either result limit.
export function sessionState(
  zone:
    | string
    | SQL = sql`coalesce((select ${teamSettings.timeZone} from ${teamSettings}), ${defaultTeamTimeZone})`,
  at = sql`now()`,
) {
  return sql<AttendanceRecord['session']>`case
    when ${attendance.checked_out_at} is not null then null
    when ${attendance.checked_in_at} < ${at} - coalesce((select ${attendanceCreditRules.staleMinutes} from ${attendanceCreditRules}), ${defaultCreditRules.staleMinutes}) * interval '1 minute'
      and (${attendance.checked_in_at} at time zone ${zone})::date
        <> (${at} at time zone ${zone})::date then 'missing'
    else 'active'
  end`;
}

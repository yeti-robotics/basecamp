import type { AttendanceCreditRules } from '@repo/contracts/attendance';
import { and, desc, eq, gt, lte } from 'drizzle-orm';
import type { AppDatabase } from '../database/database.service.js';
import { events, attendanceCreditRules as rules } from '../database/schema/index.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';
import type { Attendance } from './attendance.schema.js';

type Reader = Pick<AppDatabase, 'select'>;
export const defaultCreditRules: AttendanceCreditRules = {
  staleMinutes: 18 * 60,
  creditMinutes: 90,
  meetingPercent: null,
};

export async function readCreditRules(db: Reader): Promise<AttendanceCreditRules> {
  const [row] = await db
    .select({
      staleMinutes: rules.staleMinutes,
      creditMinutes: rules.creditMinutes,
      meetingPercent: rules.meetingPercent,
    })
    .from(rules)
    .limit(1);
  return row ?? defaultCreditRules;
}

export function isStaleSession(zone: string, start: Date, now: Date, rules: AttendanceCreditRules) {
  return (
    +now - +start > rules.staleMinutes * 60000 &&
    localDateInTimeZone(start, zone) !== localDateInTimeZone(now, zone)
  );
}

export async function missedCheckout(
  db: Reader,
  last: Attendance,
  now: Date,
  rules: AttendanceCreditRules,
) {
  const start = new Date(last.checkedInAt);
  const percent = rules.meetingPercent;
  if (percent !== null && last.category === 'meeting') {
    const [meeting] = await db
      .select({ id: events.id, start: events.starts_at, end: events.ends_at })
      .from(events)
      .where(
        and(
          eq(events.status, 'scheduled'),
          eq(events.hour_category, 'meeting'),
          last.eventId !== null
            ? eq(events.id, last.eventId)
            : and(lte(events.starts_at, start), gt(events.ends_at, start)),
        ),
      )
      .orderBy(desc(events.starts_at), desc(events.id))
      .limit(1);
    if (meeting) {
      const duration = Math.round(((+meeting.end - +meeting.start) * percent) / 100);
      return {
        checkedOutAt: new Date(Math.min(+now, +start + duration)),
        reason: `${percent}% of scheduled meeting #${meeting.id}`,
      };
    }
  }
  return {
    checkedOutAt: new Date(+start + rules.creditMinutes * 60000),
    reason: `${rules.creditMinutes} minutes${percent === null ? '' : ' (no matching meeting)'}`,
  };
}

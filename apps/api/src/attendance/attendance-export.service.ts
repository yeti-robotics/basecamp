import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { attendance, events, user } from '../database/schema/index.js';
import { seasonBounds } from '../seasons/season-timezone.js';
import { MS_PER_HOUR } from './attendance.constants.js';
import { attendanceRecordColumns } from './attendance-queries.js';

const SHEETS_EPOCH = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 24 * MS_PER_HOUR;

function sheetDateTime(date: Date, formatter: Intl.DateTimeFormat): number {
  // In en-US, longOffset is GMT or GMT±HH:MM, with seconds for some historical offsets.
  const offset = formatter.formatToParts(date).find((part) => part.type === 'timeZoneName')?.value;
  const [hours = 0, minutes = 0, seconds = 0] = offset?.slice(4).split(':').map(Number) ?? [];
  const direction = offset?.startsWith('GMT-') ? -1 : 1;
  const offsetMs = direction * (hours * MS_PER_HOUR + minutes * 60_000 + seconds * 1000);
  // Sheets stores local wall-clock times as fractions of days since 1899-12-30.
  return (date.getTime() + offsetMs - SHEETS_EPOCH) / MS_PER_DAY;
}

@Injectable()
export class AttendanceExportService {
  constructor(private readonly database: DatabaseService) {}

  async rows(
    season: { starts_on: string; ends_on: string },
    zone: string,
  ): Promise<(string | number | boolean | null)[][]> {
    const bounds = seasonBounds(season.starts_on, season.ends_on, zone);
    const records = await this.database.db
      .select({
        preferredName: user.preferredName,
        firstName: user.firstName,
        lastName: user.lastName,
        eventName: events.name,
        checkedInAt: attendance.checked_in_at,
        checkedOutAt: attendance.checked_out_at,
        edited: attendanceRecordColumns.edited,
      })
      .from(attendance)
      .leftJoin(user, eq(attendance.user_id, user.id))
      .leftJoin(events, eq(attendance.event_id, events.id))
      .where(
        and(
          eq(attendance.category, 'meeting'),
          gte(attendance.checked_in_at, bounds.started_at),
          lt(attendance.checked_in_at, bounds.ended_at),
          // Keep manual attendance without an event, even when excluding outreach events.
          sql`${events.event_type} is distinct from 'outreach'`,
          sql`${events.hour_category} is distinct from 'outreach'`,
        ),
      )
      .orderBy(desc(attendance.checked_in_at), desc(attendance.id));

    const offsetFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      timeZoneName: 'longOffset',
      hour: 'numeric',
    });

    return [
      ['Member Name', 'Event', 'Date', 'Check In', 'Check Out', 'Session Open', 'Edited'],
      ...records.map((record) => {
        const checkIn = sheetDateTime(record.checkedInAt, offsetFormatter);
        const name =
          record.preferredName?.trim() ||
          [record.firstName?.trim(), record.lastName?.trim()].filter(Boolean).join(' ');
        return [
          name || null,
          record.eventName,
          Math.floor(checkIn),
          checkIn,
          record.checkedOutAt === null ? null : sheetDateTime(record.checkedOutAt, offsetFormatter),
          record.checkedOutAt === null,
          Boolean(record.edited),
        ];
      }),
    ];
  }
}

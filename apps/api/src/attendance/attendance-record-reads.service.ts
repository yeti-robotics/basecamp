import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AttendanceRecord,
  AttendanceRecordFilter,
  AttendanceRecordList,
} from '@repo/contracts/attendance';
import { and, desc, eq, gte, ilike, lte } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  type AttendanceStatus,
  attendance,
  attendanceStatus,
  events,
  user,
} from '../database/schema/index.js';
import { TeamTimeZone } from '../database/team-time-zone.js';
import { parseInstant } from '../instant.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import {
  attendanceRecordColumns,
  recordedHours,
  sessionState,
  visibleAttendance,
} from './attendance-queries.js';

export type { AttendanceRecordFilter } from '@repo/contracts/attendance';
export const RECORD_LIST_LIMIT = 200;
export const RECORD_EXPORT_LIMIT = 10_000;
const SEARCH_MAX_LENGTH = 100;
type RecordRow = Omit<AttendanceRecord<Date>, 'hours'> & { creditedSeconds: number | null };

function toRecord(row: RecordRow): AttendanceRecord<Date> {
  return {
    ...row,
    edited: Boolean(row.edited),
    hours: recordedHours(row.checkedInAt, row.checkedOutAt, row.creditedSeconds),
  };
}

export async function requireAttendanceManager(
  authorization: SeasonAuthorizationService,
  userId: string,
): Promise<void> {
  if (!(await authorization.allows(userId, 'attendance.manage'))) {
    throw new ForbiddenException('Only active mentors and Team Admins can manage attendance');
  }
}

export function recordStatus(value: unknown, allowNormal: boolean): AttendanceStatus {
  const allowed = allowNormal
    ? attendanceStatus.enumValues
    : attendanceStatus.enumValues.filter((status) => status !== 'normal');
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new BadRequestException(
      allowNormal ? 'Choose a valid status' : 'Status must be manual or excused',
    );
  }
  return value as AttendanceStatus;
}

@Injectable()
export class AttendanceRecordReadsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly authorization: SeasonAuthorizationService,
    private readonly zones: TeamTimeZone,
  ) {}
  private async columns() {
    return {
      ...attendanceRecordColumns,
      memberImage: user.image,
      eventId: attendance.event_id,
      session: sessionState(await this.zones.get(this.database.db)),
    };
  }

  async list(actorId: string, filter: AttendanceRecordFilter = {}) {
    return this.queryRecords(actorId, filter, RECORD_LIST_LIMIT);
  }

  // Export all matching records within a bounded limit, not just the visible page.
  async exportRecords(actorId: string, filter: AttendanceRecordFilter = {}) {
    const result = await this.queryRecords(actorId, filter, RECORD_EXPORT_LIMIT);

    // Reject incomplete reports instead of silently dropping matching records.
    if (result.truncated) {
      throw new BadRequestException(
        'Too many records to export. Narrow the date range and try again.',
      );
    }

    return result.records;
  }

  // Both paths share the same authorization, validation, filtering, and ordering.
  private async queryRecords(
    actorId: string,
    filter: AttendanceRecordFilter,
    limit: number,
  ): Promise<AttendanceRecordList<Date>> {
    await requireAttendanceManager(this.authorization, actorId);
    const search = this.optionalSearch(filter.q);
    const from = filter.from ? parseInstant(filter.from, 'From') : undefined;
    const to = filter.to ? parseInstant(filter.to, 'To') : undefined;
    if (from && to && to < from) throw new BadRequestException('To must be on or after From');
    const status = filter.status ? recordStatus(filter.status, true) : undefined;
    const session = filter.session;
    if (session !== undefined && session !== 'active' && session !== 'missing') {
      throw new BadRequestException('Choose a valid session');
    }

    const columns = await this.columns();
    const rows = await this.database.db
      .select(columns)
      .from(attendance)
      .leftJoin(user, eq(attendance.user_id, user.id))
      .leftJoin(events, eq(attendance.event_id, events.id))
      .where(
        and(
          visibleAttendance,
          search ? ilike(columns.memberName, `%${search.replace(/[\\%_]/g, '\\$&')}%`) : undefined,
          from ? gte(attendance.checked_in_at, from) : undefined,
          to ? lte(attendance.checked_in_at, to) : undefined,
          status ? eq(attendance.status, status) : undefined,
          session ? eq(columns.session, session) : undefined,
        ),
      )
      .orderBy(desc(attendance.checked_in_at), desc(attendance.id))
      .limit(limit + 1);

    return {
      records: rows.slice(0, limit).map(toRecord),
      truncated: rows.length > limit,
    };
  }

  async findById(id: number) {
    const [row] = await this.database.db
      .select(await this.columns())
      .from(attendance)
      .leftJoin(user, eq(attendance.user_id, user.id))
      .leftJoin(events, eq(attendance.event_id, events.id))
      .where(eq(attendance.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Attendance record not found');
    return toRecord(row);
  }

  private optionalSearch(value: unknown): string | undefined {
    if (value == null) return undefined;
    if (typeof value !== 'string') throw new BadRequestException('Search must be text');
    return value.trim().slice(0, SEARCH_MAX_LENGTH) || undefined;
  }
}

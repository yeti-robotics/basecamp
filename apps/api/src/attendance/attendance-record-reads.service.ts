import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, gte, ilike, lte, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  type AttendanceStatus,
  attendance,
  attendanceAudit,
  attendanceStatus,
  events,
  user,
} from '../database/schema/index.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';

type AttendanceCategory = (typeof attendance.$inferSelect)['category'];

export const RECORD_LIST_LIMIT = 200;
export const RECORD_EXPORT_LIMIT = 10_000;
const SEARCH_MAX_LENGTH = 100;

export interface AttendanceRecordFilter {
  q?: string;
  from?: string;
  to?: string;
  status?: string;
}

// Retain reversed outreach credits for audit history, but omit them from activity and exports.
export const visibleAttendance = sql`(${events.outreach_capacity} is null or ${attendance.checked_out_at} is distinct from ${attendance.checked_in_at})`;

const recordColumns = {
  id: attendance.id,
  userId: attendance.user_id,
  memberName: user.name,
  memberImage: user.image,
  eventId: attendance.event_id,
  eventName: events.name,
  category: attendance.category,
  status: attendance.status,
  checkedInAt: attendance.checked_in_at,
  checkedOutAt: attendance.checked_out_at,
  edited: sql<boolean>`exists (select 1 from ${attendanceAudit} where ${attendanceAudit.attendance_id} = ${attendance.id} and ${attendanceAudit.action} = 'record_updated')`,
};

type RecordRow = {
  id: number;
  userId: string | null;
  memberName: string | null;
  memberImage: string | null;
  eventId: number | null;
  eventName: string | null;
  category: AttendanceCategory;
  status: AttendanceStatus;
  checkedInAt: Date;
  checkedOutAt: Date | null;
  edited: boolean;
};

export function hoursFor(checkedInAt: Date, checkedOutAt: Date | null): number {
  if (!checkedOutAt) return 0;
  const hours = (checkedOutAt.getTime() - checkedInAt.getTime()) / 3_600_000;
  return Math.max(0, Math.round(hours * 100) / 100);
}

function toRecord(row: RecordRow) {
  return {
    ...row,
    edited: Boolean(row.edited),
    hours: hoursFor(row.checkedInAt, row.checkedOutAt),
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

export function recordTimestamp(value: unknown, field: string): Date {
  if (typeof value !== 'string') throw new BadRequestException(`${field} is required`);
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    throw new BadRequestException(`${field} must be a valid timestamp`);
  }
  return timestamp;
}

@Injectable()
export class AttendanceRecordReadsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly authorization: SeasonAuthorizationService,
  ) {}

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
  private async queryRecords(actorId: string, filter: AttendanceRecordFilter, limit: number) {
    await requireAttendanceManager(this.authorization, actorId);
    const search = this.optionalSearch(filter.q);
    const from = filter.from ? recordTimestamp(filter.from, 'From') : undefined;
    const to = filter.to ? recordTimestamp(filter.to, 'To') : undefined;
    if (from && to && to < from) throw new BadRequestException('To must be on or after From');
    const status = filter.status ? recordStatus(filter.status, true) : undefined;

    const rows = await this.database.db
      .select(recordColumns)
      .from(attendance)
      .leftJoin(user, eq(attendance.user_id, user.id))
      .leftJoin(events, eq(attendance.event_id, events.id))
      .where(
        and(
          visibleAttendance,
          search ? ilike(user.name, `%${search.replace(/[\\%_]/g, '\\$&')}%`) : undefined,
          from ? gte(attendance.checked_in_at, from) : undefined,
          to ? lte(attendance.checked_in_at, to) : undefined,
          status ? eq(attendance.status, status) : undefined,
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
      .select(recordColumns)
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

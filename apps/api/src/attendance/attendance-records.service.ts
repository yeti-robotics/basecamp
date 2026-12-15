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
  AttendanceRecordSnapshot,
  AttendanceSnapshot,
  MeetingHistory,
} from '@repo/contracts/attendance';
import { and, asc, desc, eq, gt, gte, ilike, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  type AttendanceStatus,
  attendance,
  attendanceAudit,
  attendanceStatus,
  eventCategory,
  events,
  user,
} from '../database/schema/index.js';
import { TeamTimeZone } from '../database/team-time-zone.js';
import { parseInstant } from '../instant.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { STALE_SIGNIN_MIN_HOURS_MS } from './attendance.constants.js';
import {
  attendanceDisplayName,
  attendanceRecordColumns,
  recordedHours,
  visibleAttendance,
} from './attendance-queries.js';

type AttendanceCategory = (typeof eventCategory.enumValues)[number];
// `normal` is reserved for rows created by signing in.
type MentorStatus = Exclude<AttendanceStatus, 'normal'>;

export const RECORD_LIST_LIMIT = 200;
export const RECORD_EXPORT_LIMIT = 10_000;
const REASON_MAX_LENGTH = 500;
const SEARCH_MAX_LENGTH = 100;

export type { AttendanceRecordFilter } from '@repo/contracts/attendance';

export interface AttendanceRecordInput {
  userId: string;
  checkedInAt: string;
  checkedOutAt: string;
  category: AttendanceCategory;
  eventId?: number | null;
  status: MentorStatus;
  reason: string;
}

export type AttendanceRecordUpdate = Partial<Omit<AttendanceRecordInput, 'userId' | 'reason'>> & {
  reason: string;
};

type AttendanceRow = typeof attendance.$inferSelect;

// Match AttendanceService.isStaleSession before applying either result limit.
function sessionState(zone: string, at = sql`now()`) {
  return sql<AttendanceRecord['session']>`case
    when ${attendance.checked_out_at} is not null then null
    when ${attendance.checked_in_at} < ${at} - ${STALE_SIGNIN_MIN_HOURS_MS} * interval '1 millisecond'
      and (${attendance.checked_in_at} at time zone ${zone})::date
        <> (${at} at time zone ${zone})::date then 'missing'
    else 'active'
  end`;
}

type RecordRow = Omit<AttendanceRecord<Date>, 'hours'> & { creditedSeconds: number | null };

function toRecord(row: RecordRow): AttendanceRecord<Date> {
  return {
    ...row,
    edited: Boolean(row.edited),
    hours: recordedHours(row.checkedInAt, row.checkedOutAt, row.creditedSeconds),
  };
}

export function snapshot(row: AttendanceRow): AttendanceRecordSnapshot {
  return {
    ...(row.credited_seconds == null ? {} : { creditedSeconds: row.credited_seconds }),
    userId: row.user_id,
    checkedInAt: row.checked_in_at.toISOString(),
    checkedOutAt: row.checked_out_at?.toISOString() ?? null,
    category: row.category,
    eventId: row.event_id,
    status: row.status,
  };
}

@Injectable()
export class AttendanceRecordsService {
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

  async own(userId: string, page: number, category?: string): Promise<MeetingHistory<Date>> {
    if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
      throw new BadRequestException('Choose a valid history page');
    }

    const pageSize = 50;
    const categoryFilter = category === undefined ? undefined : this.category(category);
    const rows = await this.database.db
      .select({
        id: attendance.id,
        name: events.name,
        cancelled: sql<boolean>`coalesce(${events.status} = 'cancelled', false)`,
        category: attendance.category,
        status: attendance.status,
        checkedInAt: attendance.checked_in_at,
        checkedOutAt: attendance.checked_out_at,
        creditedSeconds: attendance.credited_seconds,
      })
      .from(attendance)
      .leftJoin(events, eq(attendance.event_id, events.id))
      .where(
        and(
          eq(attendance.user_id, userId),
          categoryFilter === undefined ? undefined : eq(attendance.category, categoryFilter),
        ),
      )
      .orderBy(desc(attendance.checked_in_at), desc(attendance.id))
      .limit(pageSize + 1)
      .offset((page - 1) * pageSize);

    return {
      records: rows.slice(0, pageSize).map((row) => ({
        ...row,
        hours:
          row.status === 'excused' || row.cancelled
            ? 0
            : recordedHours(row.checkedInAt, row.checkedOutAt, row.creditedSeconds),
      })),
      hasMore: rows.length > pageSize,
    };
  }

  async present(actorId: string, timestamp?: string): Promise<AttendanceSnapshot<Date>> {
    await this.requireAttendanceManager(actorId);
    const now = new Date();
    const at = timestamp === undefined ? now : parseInstant(timestamp, 'Snapshot time');
    if (at > now) throw new BadRequestException('Choose a time in the past');
    const zone = await this.zones.get(this.database.db);
    const active = sessionState(zone, sql`${at.toISOString()}::timestamptz`);

    // Count overlapping corrections once and show the most recent arrival.
    const members = await this.database.db
      .selectDistinctOn([user.id], {
        id: user.id,
        name: sql<string>`coalesce(nullif(trim(${user.preferredName}), ''), ${user.name})`,
        checkedInAt: attendance.checked_in_at,
      })
      .from(attendance)
      .innerJoin(user, eq(user.id, attendance.user_id))
      .where(
        and(
          ne(attendance.status, 'excused'),
          lte(attendance.checked_in_at, at),
          or(
            gt(attendance.checked_out_at, at),
            and(isNull(attendance.checked_out_at), eq(active, 'active')),
          ),
        ),
      )
      .orderBy(user.id, desc(attendance.checked_in_at));
    members.sort(
      (a, b) => b.checkedInAt.getTime() - a.checkedInAt.getTime() || a.name.localeCompare(b.name),
    );
    return { at, members };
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
    await this.requireAttendanceManager(actorId);
    const search = this.optionalSearch(filter.q);
    const from = filter.from ? parseInstant(filter.from, 'From') : undefined;
    const to = filter.to ? parseInstant(filter.to, 'To') : undefined;
    if (from && to && to < from) throw new BadRequestException('To must be on or after From');
    const status = filter.status ? this.status(filter.status, true) : undefined;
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

  async create(actorId: string, input: AttendanceRecordInput) {
    await this.requireAttendanceManager(actorId);
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Attendance details are required');
    }
    const userId = this.requiredText(input.userId, 'Member');
    const checkedInAt = parseInstant(input.checkedInAt, 'Start time');
    const checkedOutAt = parseInstant(input.checkedOutAt, 'End time');
    this.requireOrder(checkedInAt, checkedOutAt);
    const category = this.category(input.category);
    const eventId = this.optionalEventId(input.eventId);
    const status = this.status(input.status, false);
    const reason = this.reason(input.reason);

    const id = await this.database.db.transaction(async (tx) => {
      const [member] = await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);
      if (!member) throw new NotFoundException('Member not found');
      if (eventId !== null) await this.requireEvent(tx, eventId);

      const [created] = await tx
        .insert(attendance)
        .values({
          user_id: userId,
          checked_in_at: checkedInAt,
          checked_out_at: checkedOutAt,
          category,
          event_id: eventId,
          status,
        })
        .returning();
      if (!created) throw new Error('Attendance insert did not return a row');

      await tx.insert(attendanceAudit).values({
        attendance_id: created.id,
        actor_user_id: actorId,
        subject_user_id: userId,
        action: 'record_created',
        before: null,
        after: snapshot(created),
        reason,
      });
      return created.id;
    });
    return this.findById(id);
  }

  async update(actorId: string, id: number, input: AttendanceRecordUpdate) {
    await this.requireAttendanceManager(actorId);
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Attendance changes are required');
    }
    const reason = this.reason(input.reason);

    await this.database.db.transaction(async (tx) => {
      const [before] = await tx.select().from(attendance).where(eq(attendance.id, id)).limit(1);
      if (!before) throw new NotFoundException('Attendance record not found');
      if (before.credited_seconds != null)
        throw new BadRequestException('Correct duration credits through outreach.');
      if (before.event_id !== null) await this.requireEvent(tx, before.event_id);

      const changes: Partial<typeof attendance.$inferInsert> = {};
      if (input.checkedInAt !== undefined) {
        changes.checked_in_at = parseInstant(input.checkedInAt, 'Start time');
      }
      if (input.checkedOutAt !== undefined) {
        changes.checked_out_at = parseInstant(input.checkedOutAt, 'End time');
      }
      this.requireOrder(
        changes.checked_in_at ?? before.checked_in_at,
        changes.checked_out_at ?? before.checked_out_at,
      );
      if (input.category !== undefined) changes.category = this.category(input.category);
      if (input.status !== undefined) changes.status = this.status(input.status, false);
      if (input.eventId !== undefined) {
        changes.event_id = this.optionalEventId(input.eventId);
        if (changes.event_id !== null) await this.requireEvent(tx, changes.event_id);
      }
      if (Object.keys(changes).length === 0) {
        throw new BadRequestException('Attendance changes are required');
      }

      const [after] = await tx
        .update(attendance)
        .set(changes)
        .where(eq(attendance.id, id))
        .returning();
      if (!after) throw new NotFoundException('Attendance record not found');

      await tx.insert(attendanceAudit).values({
        attendance_id: id,
        actor_user_id: actorId,
        subject_user_id: before.user_id,
        action: 'record_updated',
        before: snapshot(before),
        after: snapshot(after),
        reason,
      });
    });
    return this.findById(id);
  }

  async history(actorId: string, id: number) {
    await this.requireAttendanceManager(actorId);
    const [record] = await this.database.db
      .select({ id: attendance.id })
      .from(attendance)
      .where(eq(attendance.id, id))
      .limit(1);
    if (!record) throw new NotFoundException('Attendance record not found');

    return this.database.db
      .select({
        id: attendanceAudit.id,
        action: attendanceAudit.action,
        actorName: attendanceDisplayName,
        before: attendanceAudit.before,
        after: attendanceAudit.after,
        reason: attendanceAudit.reason,
        createdAt: attendanceAudit.created_at,
      })
      .from(attendanceAudit)
      .leftJoin(user, eq(attendanceAudit.actor_user_id, user.id))
      .where(eq(attendanceAudit.attendance_id, id))
      .orderBy(asc(attendanceAudit.created_at), asc(attendanceAudit.id));
  }

  private async requireAttendanceManager(userId: string): Promise<void> {
    if (!(await this.authorization.allows(userId, 'attendance.manage'))) {
      throw new ForbiddenException('Only active mentors and Team Admins can manage attendance');
    }
  }

  private async findById(id: number) {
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

  private async requireEvent(
    tx: Pick<DatabaseService['db'], 'select'>,
    eventId: number,
  ): Promise<void> {
    const [event] = await tx
      .select({ id: events.id, capacity: events.outreach_capacity })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);
    if (!event) throw new NotFoundException('Event not found');
    if (event.capacity != null)
      throw new ForbiddenException('Manage credit for this opportunity from Outreach');
  }

  private requireOrder(checkedInAt: Date, checkedOutAt: Date | null): void {
    if (checkedOutAt && checkedOutAt <= checkedInAt) {
      throw new BadRequestException('End time must be after start time');
    }
  }

  private status(value: unknown, allowNormal: boolean): AttendanceStatus {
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

  private category(value: unknown): AttendanceCategory {
    if (
      typeof value !== 'string' ||
      !(eventCategory.enumValues as readonly string[]).includes(value)
    ) {
      throw new BadRequestException('Choose a valid category');
    }
    return value as AttendanceCategory;
  }

  private optionalEventId(value: unknown): number | null {
    if (value == null) return null;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      throw new BadRequestException('Choose a valid event');
    }
    return value;
  }

  private reason(value: unknown): string {
    const reason = this.requiredText(value, 'Reason');
    if (reason.length > REASON_MAX_LENGTH) {
      throw new BadRequestException(`Reason must be ${REASON_MAX_LENGTH} characters or fewer`);
    }
    return reason;
  }

  private optionalSearch(value: unknown): string | undefined {
    if (value == null) return undefined;
    if (typeof value !== 'string') throw new BadRequestException('Search must be text');
    return value.trim().slice(0, SEARCH_MAX_LENGTH) || undefined;
  }

  private requiredText(value: unknown, field: string): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw new BadRequestException(`${field} is required`);
    }
    return value.trim();
  }
}

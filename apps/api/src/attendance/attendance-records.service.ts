import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AttendanceRecordSnapshot,
  AttendanceSnapshot,
  CurrentMeetingAttendance,
  MeetingHistory,
} from '@repo/contracts/attendance';
import { and, asc, desc, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  type AttendanceStatus,
  attendance,
  attendanceAudit,
  eventCategory,
  events,
  season_memberships,
  user,
} from '../database/schema/index.js';
import { TeamTimeZone } from '../database/team-time-zone.js';
import { parseInstant } from '../instant.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { attendanceDisplayName, recordedHours, sessionState } from './attendance-queries.js';

import {
  AttendanceRecordReadsService,
  recordStatus,
  requireAttendanceManager,
} from './attendance-record-reads.service.js';

type AttendanceCategory = (typeof eventCategory.enumValues)[number];
// `normal` is reserved for rows created by signing in.
type MentorStatus = Exclude<AttendanceStatus, 'normal'>;

const REASON_MAX_LENGTH = 500;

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
    private readonly reads: AttendanceRecordReadsService,
  ) {}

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
        session: sessionState(),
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

  async currentMeeting(actorId: string): Promise<CurrentMeetingAttendance> {
    if (!(await this.authorization.allows(actorId, 'attendance.view'))) {
      throw new ForbiddenException('Active team membership is required');
    }
    const now = new Date();
    const db = this.database.db;
    const zone = await this.zones.get(db);
    const season = await this.authorization.current(now, zone);
    if (!season) return { activeMeeting: false, members: [] };
    const [meeting] = await db
      .select({ id: events.id, startsAt: events.starts_at })
      .from(events)
      .where(
        and(
          eq(events.season_id, season.id),
          eq(events.hour_category, 'meeting'),
          eq(events.status, 'scheduled'),
          lte(events.starts_at, now),
          gt(events.ends_at, now),
        ),
      )
      .orderBy(desc(events.starts_at), desc(events.id))
      .limit(1);
    if (!meeting) return { activeMeeting: false, members: [] };
    // Facility sign-ins have no event ID. Count records overlapping this meeting,
    // including members who already signed out, while excluding stale open sessions.
    const members = await db
      .select({
        name: sql<string>`coalesce(nullif(trim(${user.preferredName}), ''), ${user.name})`,
        signedIn: sql<boolean>`exists (select 1 from ${attendance} where ${attendance.user_id} = ${user.id}
          and ${attendance.category} = 'meeting' and ${attendance.status} <> 'excused'
          and (${attendance.event_id} = ${meeting.id} or ${attendance.event_id} is null)
          and ${attendance.checked_in_at} <= ${now.toISOString()}::timestamptz
          and (${attendance.checked_out_at} > ${meeting.startsAt.toISOString()}::timestamptz
            or (${attendance.checked_out_at} is null and ${sessionState(zone, sql`${now.toISOString()}::timestamptz`)} = 'active')))`,
      })
      .from(season_memberships)
      .innerJoin(user, eq(user.id, season_memberships.user_id))
      .where(
        and(
          eq(season_memberships.season_id, season.id),
          eq(season_memberships.state, 'active'),
          sql`${user.banned} is not true`,
        ),
      )
      .orderBy(asc(attendanceDisplayName), asc(user.id));
    return { activeMeeting: true, members };
  }

  async present(actorId: string, timestamp?: string): Promise<AttendanceSnapshot<Date>> {
    await requireAttendanceManager(this.authorization, actorId);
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

  async create(actorId: string, input: AttendanceRecordInput) {
    await requireAttendanceManager(this.authorization, actorId);
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Attendance details are required');
    }
    const userId = this.requiredText(input.userId, 'Member');
    const checkedInAt = parseInstant(input.checkedInAt, 'Start time');
    const checkedOutAt = parseInstant(input.checkedOutAt, 'End time');
    this.requireOrder(checkedInAt, checkedOutAt);
    const category = this.category(input.category);
    const eventId = this.optionalEventId(input.eventId);
    const status = recordStatus(input.status, false);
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
    return this.reads.findById(id);
  }

  async update(actorId: string, id: number, input: AttendanceRecordUpdate) {
    await requireAttendanceManager(this.authorization, actorId);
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
        changes.automatic_credit = false;
      }
      this.requireOrder(
        changes.checked_in_at ?? before.checked_in_at,
        changes.checked_out_at ?? before.checked_out_at,
      );
      if (input.category !== undefined) changes.category = this.category(input.category);
      if (input.status !== undefined) changes.status = recordStatus(input.status, false);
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
    return this.reads.findById(id);
  }

  async history(actorId: string, id: number) {
    await requireAttendanceManager(this.authorization, actorId);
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

  private requiredText(value: unknown, field: string): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw new BadRequestException(`${field} is required`);
    }
    return value.trim();
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { err, ok, ResultAsync } from 'neverthrow';
import { attendanceUserLock, authorizationLock } from '../access/authorization-lock.js';
import { type AppDatabase, DatabaseService } from '../database/database.service.js';
import { events } from '../database/schema/events.js';
import {
  account,
  attendance,
  hour_requirements,
  season_memberships,
} from '../database/schema/index.js';
import { type Attendance, AttendanceSchema } from './attendance.schema.js';

export class MissingDiscordAccount extends Error {}

export function asError(error: unknown) {
  return error instanceof Error ? error : new Error(String(error));
}

export type AttendanceCreate = {
  userId: string;
  checkedInAt: Date;
  category: 'meeting' | 'outreach';
  eventId: number | null;
};

export type AttendanceUpdate = {
  automaticCredit?: boolean;
  checkedInAt?: Date;
  checkedOutAt?: Date | null;
  category?: 'meeting' | 'outreach';
  eventId?: number | null;
};

export type AttendanceTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

type MembershipRequirementFields = Pick<
  typeof season_memberships.$inferSelect,
  'role' | 'student_experience' | 'legacy_status'
>;

export function getRequirementStatus(
  membership: MembershipRequirementFields,
): typeof hour_requirements.$inferSelect.status | null {
  if (membership.role === 'mentor' || membership.role === 'team_admin') {
    return 'mentor';
  }

  return membership.student_experience;
}

@Injectable()
export class AttendanceRepository {
  private readonly logger = new Logger(AttendanceRepository.name);

  constructor(private readonly database: DatabaseService) {}

  getLast(userId: string): ResultAsync<Attendance | null, Error> {
    return ResultAsync.fromPromise(this.readLast(this.database.db, userId), asError);
  }

  /**
   * Run a state transition under the locks shared with authorization changes and other
   * attendance writes. Lock season dates, roster authorization, then user attendance.
   */
  withUserTransition<T>(
    userId: string,
    operation: (tx: AttendanceTransaction) => Promise<T>,
  ): ResultAsync<T, Error> {
    return ResultAsync.fromPromise(
      this.database.db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock_shared(hashtext('basecamp-season-dates'))`,
        );
        await tx.execute(authorizationLock());
        await tx.execute(attendanceUserLock(userId));
        return operation(tx);
      }),
      asError,
    );
  }

  async readLast(tx: Pick<AppDatabase, 'select'>, userId: string): Promise<Attendance | null> {
    const [row] = await tx
      .select()
      .from(attendance)
      .where(eq(attendance.user_id, userId))
      .orderBy(
        desc(isNull(attendance.checked_out_at)),
        desc(attendance.checked_in_at),
        desc(attendance.id),
      )
      .limit(1);
    return row ? this.parseRow(row) : null;
  }

  async createRecordInTransaction(
    tx: AttendanceTransaction,
    record: AttendanceCreate,
  ): Promise<Attendance> {
    if (record.eventId != null) {
      const [event] = await tx
        .select({ capacity: events.outreach_capacity })
        .from(events)
        .where(eq(events.id, record.eventId))
        .limit(1);
      if (event?.capacity != null)
        throw new Error('Manage credit for this opportunity from Outreach');
    }
    const [last] = await tx
      .select({ id: attendance.id })
      .from(attendance)
      .where(and(eq(attendance.user_id, record.userId), isNull(attendance.checked_out_at)))
      .limit(1);
    if (last) throw new Error('User is already signed in');

    const [row] = await tx
      .insert(attendance)
      .values({
        user_id: record.userId,
        checked_in_at: record.checkedInAt,
        checked_out_at: null,
        category: record.category,
        event_id: record.eventId,
      })
      .returning();
    if (!row) throw new Error('Attendance record was not created');
    return this.parseRow(row);
  }

  async updateRecordInTransaction(
    tx: AttendanceTransaction,
    recordId: number,
    userId: string,
    updates: AttendanceUpdate,
    requireOpen = false,
  ): Promise<Attendance> {
    const setObject: Partial<typeof attendance.$inferInsert> = {};
    if (updates.automaticCredit !== undefined) setObject.automatic_credit = updates.automaticCredit;
    if (updates.checkedInAt !== undefined) setObject.checked_in_at = updates.checkedInAt;
    if (updates.checkedOutAt !== undefined) setObject.checked_out_at = updates.checkedOutAt;
    if (updates.category !== undefined) setObject.category = updates.category;
    if (updates.eventId !== undefined) setObject.event_id = updates.eventId;

    const condition = and(
      eq(attendance.id, recordId),
      eq(attendance.user_id, userId),
      ...(requireOpen ? [isNull(attendance.checked_out_at)] : []),
    );
    const [row] = await tx.update(attendance).set(setObject).where(condition).returning();
    if (!row) throw new Error('Attendance record was not updated');
    return this.parseRow(row);
  }

  private parseRow(row: typeof attendance.$inferSelect): Attendance {
    const parseableRow = {
      id: row.id,
      userId: row.user_id,
      checkedInAt: row.checked_in_at.toISOString(),
      checkedOutAt: row.checked_out_at ? row.checked_out_at.toISOString() : null,
      category: row.category,
      eventId: row.event_id,
    };

    const parsed = AttendanceSchema.safeParse(parseableRow);

    if (!parsed.success) {
      this.logger.error(`Invalid attendance row: ${parsed.error.message}`);
      throw parsed.error;
    }

    return parsed.data;
  }

  getUserIdByDiscordId(discordId: string): ResultAsync<string, Error> {
    return ResultAsync.fromPromise<{ userId: string }[], Error>(
      this.database.db
        .select({ userId: account.userId })
        .from(account)
        .where(and(eq(account.accountId, discordId), eq(account.providerId, 'discord')))
        .limit(1),
      asError,
    ).andThen((result) => {
      if (!result.length) {
        return err(new MissingDiscordAccount('User not found'));
      }

      return ok(result[0].userId);
    });
  }
}

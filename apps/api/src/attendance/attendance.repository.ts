import { Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { err, ok, Result, ResultAsync } from 'neverthrow';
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

export type AttendanceCreate = {
  userId: string;
  checkedInAt: Date;
  category: 'meeting' | 'outreach';
  eventId: number | null;
};

export type AttendanceUpdate = {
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
    return ResultAsync.fromPromise<(typeof attendance.$inferSelect)[], Error>(
      this.database.db
        .select()
        .from(attendance)
        .where(eq(attendance.user_id, userId))
        .orderBy(
          desc(isNull(attendance.checked_out_at)),
          desc(attendance.checked_in_at),
          desc(attendance.id),
        )
        .limit(1),
      (error) => (error instanceof Error ? error : new Error(String(error))),
    ).andThen((result) => this.parseRow(result[0]));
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
      (error) => (error instanceof Error ? error : new Error(String(error))),
    );
  }

  async getLastInTransaction(
    tx: AttendanceTransaction,
    userId: string,
  ): Promise<Attendance | null> {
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
    const parsed = this.parseRow(row);
    if (parsed.isErr()) throw parsed.error;
    return parsed.value;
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
    const parsed = this.parseRow(row);
    if (parsed.isErr()) throw parsed.error;
    if (!parsed.value) throw new Error('Attendance record was not created');
    return parsed.value;
  }

  async updateRecordInTransaction(
    tx: AttendanceTransaction,
    recordId: number,
    userId: string,
    updates: AttendanceUpdate,
    requireOpen = false,
  ): Promise<Attendance> {
    const setObject: Partial<typeof attendance.$inferInsert> = {};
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
    const parsed = this.parseRow(row);
    if (parsed.isErr()) throw parsed.error;
    if (!parsed.value) throw new Error('Attendance record was not updated');
    return parsed.value;
  }

  createRecord(record: AttendanceCreate): ResultAsync<Attendance, Error> {
    return ResultAsync.fromPromise<(typeof attendance.$inferSelect)[], Error>(
      this.database.db.transaction(async (tx) => {
        await tx.execute(attendanceUserLock(record.userId));

        const [last] = await tx
          .select({ checked_out_at: attendance.checked_out_at })
          .from(attendance)
          .where(eq(attendance.user_id, record.userId))
          .orderBy(desc(attendance.checked_in_at), desc(attendance.id))
          .limit(1);

        if (last && last.checked_out_at === null) {
          throw new Error('User is already signed in');
        }

        return tx
          .insert(attendance)
          .values({
            user_id: record.userId,
            checked_in_at: record.checkedInAt,
            checked_out_at: null,
            category: record.category,
            event_id: record.eventId,
          })
          .returning();
      }),
      (error) => (error instanceof Error ? error : new Error(String(error))),
    ).andThen((rows) =>
      this.parseRow(rows[0]).andThen((row) =>
        row ? ok(row) : err(new Error('Attendance record was not created')),
      ),
    );
  }

  updateLast(userId: string, updates: AttendanceUpdate): ResultAsync<Attendance | null, Error> {
    const setObject: Partial<typeof attendance.$inferInsert> = {};

    if (updates.checkedInAt !== undefined) {
      setObject.checked_in_at = updates.checkedInAt;
    }
    if (updates.checkedOutAt !== undefined) {
      setObject.checked_out_at = updates.checkedOutAt;
    }
    if (updates.category !== undefined) {
      setObject.category = updates.category;
    }
    if (updates.eventId !== undefined) {
      setObject.event_id = updates.eventId;
    }

    return ResultAsync.fromPromise<(typeof attendance.$inferSelect)[], Error>(
      this.database.db.transaction(async (tx) => {
        await tx.execute(attendanceUserLock(userId));

        const [last] = await tx
          .select({ id: attendance.id })
          .from(attendance)
          .where(eq(attendance.user_id, userId))
          .orderBy(desc(attendance.checked_in_at), desc(attendance.id))
          .limit(1);

        if (!last) {
          throw new Error('No attendance record found to update');
        }

        const condition =
          updates.checkedOutAt != null
            ? and(eq(attendance.id, last.id), isNull(attendance.checked_out_at))
            : eq(attendance.id, last.id);

        return tx.update(attendance).set(setObject).where(condition).returning();
      }),
      (error) => (error instanceof Error ? error : new Error(String(error))),
    ).andThen((result) =>
      this.parseRow(result[0]).andThen((row) =>
        row ? ok(row) : err(new Error('Attendance record was not updated')),
      ),
    );
  }

  private parseRow(
    row: typeof attendance.$inferSelect | undefined,
  ): Result<Attendance | null, Error> {
    if (!row) {
      return ok(null);
    }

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
      return err(parsed.error);
    }

    return ok(parsed.data);
  }

  getUserIdByDiscordId(discordId: string): ResultAsync<string, Error> {
    return ResultAsync.fromPromise<{ userId: string }[], Error>(
      this.database.db
        .select({ userId: account.userId })
        .from(account)
        .where(and(eq(account.accountId, discordId), eq(account.providerId, 'discord')))
        .limit(1),
      (error) => (error instanceof Error ? error : new Error(String(error))),
    ).andThen((result) => {
      if (!result.length) {
        return err(new Error('User not found'));
      }

      return ok(result[0].userId);
    });
  }
}

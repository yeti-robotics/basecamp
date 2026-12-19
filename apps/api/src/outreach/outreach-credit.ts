import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { snapshot } from '../attendance/attendance-records.service.js';
import type { AppDatabase } from '../database/database.service.js';
import {
  attendance,
  attendanceAudit,
  events,
  outreachAttendanceAudit,
  outreachRegistrations,
} from '../database/schema/index.js';
import { instant } from '../instant.js';

export interface CreditInput {
  checkedInAt: string;
  checkedOutAt: string;
  reason: string;
}

type CreditTransaction = Pick<AppDatabase, 'select' | 'insert' | 'update'>;

export async function writeOutreachCredit(
  tx: CreditTransaction,
  actorId: string,
  userId: string,
  event: typeof events.$inferSelect,
  now: Date,
  input: CreditInput,
  correction: boolean,
) {
  if (event.status !== 'scheduled' || event.ends_at > now) {
    throw new ConflictException('Credit is available after the opportunity ends');
  }
  const start = new Date(input?.checkedInAt);
  const end = new Date(input?.checkedOutAt);
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (
    !instant.safeParse(input?.checkedInAt).success ||
    !instant.safeParse(input?.checkedOutAt).success ||
    !Number.isFinite(+start) ||
    !Number.isFinite(+end) ||
    end <= start ||
    start < event.starts_at ||
    end > event.ends_at
  ) {
    throw new BadRequestException(
      'Actual start and end must be within the opportunity and in order',
    );
  }
  if (!reason || reason.length > 500)
    throw new BadRequestException('Enter a reason of up to 500 characters');
  const target = and(
    eq(outreachRegistrations.event_id, event.id),
    eq(outreachRegistrations.user_id, userId),
    isNull(outreachRegistrations.withdrawn_at),
  );
  const [registration] = await tx.select().from(outreachRegistrations).where(target);
  if (!registration)
    throw new NotFoundException('An active registration is required to approve credit');

  if (registration.attendance_outcome && registration.attendance_outcome !== 'present') {
    throw new ConflictException(
      'Mark this volunteer present on the attendance sheet before approving hours',
    );
  }

  const creditId = registration.attendance_id;
  const [linked] =
    creditId === null ? [] : await tx.select().from(attendance).where(eq(attendance.id, creditId));
  if (linked && +linked.checked_in_at === +start && +linked.checked_out_at! === +end) {
    return { attendanceId: linked.id };
  }
  if (linked && !correction)
    throw new ConflictException('Credit already exists. Submit a correction instead.');
  if (!linked && correction)
    throw new ConflictException('Approve participation before correcting hours');
  const [duplicate] = await tx
    .select()
    .from(attendance)
    .where(
      and(
        eq(attendance.user_id, userId),
        eq(attendance.event_id, event.id),
        creditId === null ? undefined : ne(attendance.id, creditId),
      ),
    )
    .limit(1);
  // A reversed credit retains its row for the audit foreign key. It may be
  // re-approved by updating that same zero-duration entry, never by inserting a second one.
  if (
    duplicate &&
    (linked ||
      duplicate.category !== 'outreach' ||
      duplicate.status !== 'manual' ||
      duplicate.credited_seconds != null ||
      !duplicate.checked_out_at ||
      +duplicate.checked_in_at !== +duplicate.checked_out_at)
  )
    throw new ConflictException(
      'An attendance record already exists for this member and opportunity',
    );

  const before = linked ?? duplicate;
  const times = {
    checked_in_at: start,
    checked_out_at: end,
    ...(before?.credited_seconds == null ? {} : { credited_seconds: null }),
  };
  const [after] = before
    ? await tx.update(attendance).set(times).where(eq(attendance.id, before.id)).returning()
    : await tx
        .insert(attendance)
        .values({
          ...times,
          user_id: userId,
          event_id: event.id,
          category: 'outreach',
          status: 'manual',
        })
        .returning();
  if (!after) throw new Error('Outreach credit was not saved');
  if (!linked) {
    const markPresent = !registration.attendance_outcome;
    await tx
      .update(outreachRegistrations)
      .set({
        attendance_id: after.id,
        ...(markPresent && { attendance_outcome: 'present', marked_by: actorId, marked_at: now }),
      })
      .where(target);
    if (markPresent) {
      await tx.insert(outreachAttendanceAudit).values({
        actor_user_id: actorId,
        event_id: event.id,
        user_id: userId,
        before: { outcome: null, note: registration.attendance_note },
        after: { outcome: 'present', note: registration.attendance_note },
        reason,
      });
    }
  }
  await tx.insert(attendanceAudit).values({
    attendance_id: after.id,
    actor_user_id: actorId,
    subject_user_id: userId,
    action: before ? 'record_updated' : 'record_created',
    before: before ? snapshot(before) : null,
    after: snapshot(after),
    reason,
  });
  return { attendanceId: after.id };
}

export async function reverseOutreachCredit(
  tx: CreditTransaction,
  actorId: string,
  attendanceId: number,
  reason: string,
) {
  const [before] = await tx.select().from(attendance).where(eq(attendance.id, attendanceId));
  if (before?.status !== 'manual' || before.category !== 'outreach') {
    throw new ConflictException('Could not reverse this outreach credit');
  }
  const [after] = await tx
    .update(attendance)
    .set({
      checked_out_at: before.checked_in_at,
      ...(before.credited_seconds == null ? {} : { credited_seconds: null }),
    })
    .where(eq(attendance.id, attendanceId))
    .returning();
  await tx.insert(attendanceAudit).values({
    attendance_id: attendanceId,
    actor_user_id: actorId,
    subject_user_id: before.user_id,
    action: 'record_updated',
    before: snapshot(before),
    after: snapshot(after),
    reason,
  });
}

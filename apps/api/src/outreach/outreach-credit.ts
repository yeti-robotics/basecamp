import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { snapshot } from '../attendance/attendance-records.service.js';
import type { AppDatabase } from '../database/database.service.js';
import {
  attendance,
  attendanceAudit,
  events,
  outreachRegistrations,
} from '../database/schema/index.js';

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
    typeof input?.checkedInAt !== 'string' ||
    typeof input?.checkedOutAt !== 'string' ||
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

  const creditId = registration.attendance_id;
  const [before] =
    creditId === null ? [] : await tx.select().from(attendance).where(eq(attendance.id, creditId));
  if (before && +before.checked_in_at === +start && +before.checked_out_at! === +end) {
    return { attendanceId: before.id };
  }
  if (before && !correction)
    throw new ConflictException('Credit already exists. Submit a correction instead.');
  if (!before && correction)
    throw new ConflictException('Approve participation before correcting hours');
  const [duplicate] = await tx
    .select({ id: attendance.id })
    .from(attendance)
    .where(
      and(
        eq(attendance.user_id, userId),
        eq(attendance.event_id, event.id),
        creditId === null ? undefined : ne(attendance.id, creditId),
      ),
    )
    .limit(1);
  if (duplicate)
    throw new ConflictException(
      'An attendance record already exists for this member and opportunity',
    );

  const times = { checked_in_at: start, checked_out_at: end };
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
  if (!before)
    await tx.update(outreachRegistrations).set({ attendance_id: after.id }).where(target);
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

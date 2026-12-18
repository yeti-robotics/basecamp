import { ConflictException } from '@nestjs/common';
import type { ImportCredit } from '@repo/contracts/integrations';
import { and, eq } from 'drizzle-orm';
import { snapshot } from '../attendance/attendance-records.service.js';
import {
  attendance,
  attendanceAudit,
  outreachAttendanceAudit,
  outreachRegistrations as registrations,
  type StoredEvent,
} from '../database/schema/index.js';
import { localMidnightInTimeZone } from '../seasons/season-timezone.js';
import type { Client, Tx } from './integrations.service.js';

export async function saveCredit(
  tx: Tx,
  client: Client,
  eventId: number,
  uid: string,
  credit: ImportCredit,
  day: string,
  priorDay: string | undefined,
  zone: string,
  prior: StoredEvent['credits'][number] | undefined,
) {
  const stamp = localMidnightInTimeZone(day, zone);
  const reason = `Imported by ${client.name} (#${client.id})`;
  const [registration] = await tx
    .select()
    .from(registrations)
    .where(and(eq(registrations.event_id, eventId), eq(registrations.user_id, uid)))
    .for('update');
  const [before] = await tx
    .select()
    .from(attendance)
    .where(and(eq(attendance.event_id, eventId), eq(attendance.user_id, uid)))
    .for('update');
  if (prior) {
    if (
      !before ||
      !priorDay ||
      before.id !== prior.attendanceId ||
      before.credited_seconds !== prior.seconds ||
      before.category !== 'outreach' ||
      before.status !== 'manual' ||
      +before.checked_in_at !== +localMidnightInTimeZone(priorDay, zone) ||
      registration?.attendance_id !== before.id ||
      registration.withdrawn_at ||
      registration.attendance_outcome !== 'present'
    )
      throw new ConflictException('Local credit change requires review');
    if (prior.seconds === credit.seconds && priorDay === day)
      return { id: before.id, changed: prior.sourceIds.length !== credit.sourceIds.length };
  } else if (registration || before)
    throw new ConflictException('Registration already exists outside this import');
  const times = { checked_in_at: stamp, checked_out_at: stamp, credited_seconds: credit.seconds };
  const [after] = before
    ? await tx.update(attendance).set(times).where(eq(attendance.id, before.id)).returning()
    : await tx
        .insert(attendance)
        .values({
          ...times,
          user_id: uid,
          event_id: eventId,
          status: 'manual',
          category: 'outreach',
        })
        .returning();
  if (!before) {
    await tx.insert(registrations).values({
      user_id: uid,
      event_id: eventId,
      attendance_id: after.id,
      attendance_outcome: 'present',
      registered_at: stamp,
      marked_at: new Date(),
    });
    await tx.insert(outreachAttendanceAudit).values({
      integration_id: client.id,
      user_id: uid,
      event_id: eventId,
      before: { outcome: null, note: null },
      after: { outcome: 'present', note: null },
      reason,
    });
  }
  await tx.insert(attendanceAudit).values({
    attendance_id: after.id,
    subject_user_id: uid,
    action: before ? 'record_updated' : 'record_created',
    before: before ? snapshot(before) : null,
    after: snapshot(after),
    reason,
  });
  return { id: after.id, changed: true };
}

import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Roll } from '@repo/contracts/outreach';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  attendance,
  outreachAttendanceAudit as audit,
  events,
  integrations,
  outreachRegistrations as registrations,
  user,
} from '../database/schema/index.js';
import { instant } from '../instant.js';
import { isStudent, OutreachService, type Transaction } from './outreach.service.js';
import { reverseOutreachCredit, writeOutreachCredit } from './outreach-credit.js';

type Opportunity = typeof events.$inferSelect;

const attendanceSheet = z.strictObject({
  version: z.string().optional(),
  marks: z.array(
    z.strictObject({
      userId: z.string().min(1),
      outcome: z.enum(['present', 'absent', 'excused']).nullable(),
      note: z.string().trim().max(500).nullish(),
      substitute: z.boolean().optional(),
      checkedInAt: instant.optional(),
      checkedOutAt: instant.optional(),
    }),
  ),
  approve: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
  held: z.boolean().optional(),
  impactNotes: z.string().trim().max(2000).nullish(),
});
type Sheet = z.infer<typeof attendanceSheet>;

async function roster(tx: Transaction, event: Opportunity) {
  const participants = await tx
    .select({
      userId: user.id,
      name: sql<string>`coalesce(${user.preferredName}, ${user.name})`,
      source: registrations.registration_source,
      outcome: registrations.attendance_outcome,
      note: registrations.attendance_note,
      attendanceId: registrations.attendance_id,
      checkedInAt: attendance.checked_in_at,
      checkedOutAt: attendance.checked_out_at,
    })
    .from(registrations)
    .innerJoin(user, eq(registrations.user_id, user.id))
    .leftJoin(attendance, eq(attendance.id, registrations.attendance_id))
    .where(and(eq(registrations.event_id, event.id), isNull(registrations.withdrawn_at)))
    .orderBy(asc(user.name), asc(user.id));

  // Engagement edits are independent of the roll. Only changes to attendance
  // inputs should invalidate a mentor's open draft.
  const version = createHash('sha256')
    .update(
      JSON.stringify([
        event.id,
        event.season_id,
        event.starts_at,
        event.ends_at,
        event.status,
        event.outreach_capacity,
        event.held_at,
        event.impact_notes,
        participants,
      ]),
    )
    .digest('hex');
  return { participants, version };
}
type Participant = Awaited<ReturnType<typeof roster>>['participants'][number];

function checkCapacity(participants: Participant[], marks: Sheet['marks'], capacity: number) {
  // Apply the entire roll before checking. A substitute can fill a seat vacated by an
  // absence in this same save, regardless of row order. Unmarked volunteers retain seats.
  const outcomes = new Map(participants.map((p) => [p.userId, p.outcome]));
  const seen = new Set<string>();
  for (const mark of marks) {
    if (seen.has(mark.userId)) throw new BadRequestException('Enter one mark per volunteer');
    seen.add(mark.userId);
    if (!outcomes.has(mark.userId) && !mark.substitute) {
      throw new BadRequestException('Only registered volunteers or substitutes may be marked');
    }
    outcomes.set(mark.userId, mark.outcome);
  }
  const seats = [...outcomes.values()].filter((outcome) => !outcome || outcome === 'present');
  if (seats.length > capacity)
    throw new ConflictException(
      'Volunteer capacity exceeded. Mark absences before adding substitutes.',
    );
}

@Injectable()
export class RollService {
  constructor(private readonly outreach: OutreachService) {}

  sheet(actorId: string, id: number): Promise<Roll<Date>> {
    return this.outreach.transaction(async (tx, now) => {
      const season = await this.outreach.requireStaff(tx, actorId, now);
      const event = await this.outreach.opportunity(tx, id);
      const { participants, version } = await roster(tx, event);
      const expected = new Set(participants.map((p) => p.userId));
      const eligible =
        event.season_id === season.id && event.status === 'scheduled'
          ? await this.outreach.eligibleStudents(tx, season.id, now)
          : [];
      const history = await tx
        .select({
          userId: audit.user_id,
          actorName: sql<string | null>`coalesce(${user.name},${integrations.name})`,
          before: audit.before,
          after: audit.after,
          reason: audit.reason,
          createdAt: audit.created_at,
        })
        .from(audit)
        .leftJoin(user, eq(audit.actor_user_id, user.id))
        .leftJoin(integrations, eq(audit.integration_id, integrations.id))
        .where(eq(audit.event_id, id))
        .orderBy(desc(audit.created_at), desc(audit.id));
      return {
        participants,
        version,
        history,
        eligible: eligible.filter((p) => !expected.has(p.id)),
        impactNotes: event.impact_notes,
        held: !!event.held_at,
      };
    });
  }

  save(actorId: string, id: number, input: unknown) {
    return this.outreach.transaction(async (tx, now) => {
      const season = await this.outreach.requireStaff(tx, actorId, now);
      const event = await this.outreach.opportunity(tx, id);
      const parsed = attendanceSheet.safeParse(input);
      if (!parsed.success)
        throw new BadRequestException('Check the attendance marks, notes and impact fields');
      const sheet = parsed.data;
      if (event.status !== 'scheduled' || event.starts_at > now) {
        throw new ConflictException(
          'Take attendance once this session has started, unless cancelled',
        );
      }
      if (event.ends_at > now && sheet.approve) {
        throw new ConflictException('Approve hours after the session ends');
      }
      const { participants, version } = await roster(tx, event);
      if (sheet.version !== undefined && version !== sheet.version) {
        throw new ConflictException(
          'Attendance changed since you opened this sheet. Reload and try again.',
        );
      }
      checkCapacity(participants, sheet.marks, event.outreach_capacity ?? 0);
      const byId = new Map(participants.map((p) => [p.userId, p]));
      for (const mark of sheet.marks) {
        const participant = byId.get(mark.userId);
        if (!participant) {
          if (season.id !== event.season_id)
            throw new ConflictException('Only add substitutes in the current season');
          await this.addSubstitute(tx, event, mark.userId, now);
        }
        await saveMark(tx, actorId, event, participant, mark, sheet, now);
      }
      await saveImpact(tx, event, sheet, now);
      return { saved: true };
    });
  }

  private async addSubstitute(tx: Transaction, event: Opportunity, userId: string, now: Date) {
    const role = await this.outreach.role(tx, userId, event.season_id, now);
    if (!isStudent(role)) {
      throw new ForbiddenException('Only active students can substitute');
    }
    const values = {
      registered_at: now,
      withdrawn_at: null,
      registration_source: 'substitute',
      membership_id: null,
    };
    await tx
      .insert(registrations)
      .values({ event_id: event.id, user_id: userId, ...values })
      .onConflictDoUpdate({ target: [registrations.event_id, registrations.user_id], set: values });
  }
}

async function saveMark(
  tx: Transaction,
  actorId: string,
  event: Opportunity,
  participant: Participant | undefined,
  mark: Sheet['marks'][number],
  sheet: Sheet,
  now: Date,
) {
  if (
    (mark.checkedInAt !== undefined || mark.checkedOutAt !== undefined) &&
    (mark.outcome !== 'present' || !sheet.approve)
  ) {
    throw new BadRequestException('Only approve hours for present volunteers');
  }
  const outcome = participant?.outcome ?? null;
  const note = participant?.note ?? null;
  const after = { outcome: mark.outcome, note: mark.note === undefined ? note : mark.note || null };
  const changed = outcome !== after.outcome;
  const reason = sheet.reason || 'Session attendance';
  if (changed && outcome && !sheet.reason)
    throw new BadRequestException('Enter a reason for correcting attendance');
  if (!participant || changed || note !== after.note) {
    if (participant?.attendanceId && mark.outcome !== 'present') {
      await reverseOutreachCredit(tx, actorId, participant.attendanceId, reason);
    }
    await tx
      .update(registrations)
      .set({
        attendance_outcome: after.outcome,
        attendance_note: after.note,
        marked_at: now,
        marked_by: actorId,
        ...(after.outcome !== 'present' && { attendance_id: null }),
      })
      .where(and(eq(registrations.event_id, event.id), eq(registrations.user_id, mark.userId)));
    await tx.insert(audit).values({
      event_id: event.id,
      actor_user_id: actorId,
      user_id: mark.userId,
      before: { outcome, note },
      after,
      reason,
    });
  }

  if (mark.outcome !== 'present' || !sheet.approve) return;
  const checkedInAt =
    mark.checkedInAt ?? (participant?.checkedInAt ?? event.starts_at).toISOString();
  const checkedOutAt =
    mark.checkedOutAt ?? (participant?.checkedOutAt ?? event.ends_at).toISOString();
  if (participant?.attendanceId) {
    if (
      +new Date(checkedInAt) === participant.checkedInAt?.getTime() &&
      +new Date(checkedOutAt) === participant.checkedOutAt?.getTime()
    )
      return;
    if (!sheet.reason) throw new BadRequestException('Enter a reason for correcting hours');
  }
  await writeOutreachCredit(
    tx,
    actorId,
    mark.userId,
    event,
    now,
    {
      checkedInAt,
      checkedOutAt,
      reason,
    },
    !!participant?.attendanceId,
  );
}

async function saveImpact(tx: Transaction, event: Opportunity, sheet: Sheet, now: Date) {
  const held = sheet.held ?? !!event.held_at;
  const notes = sheet.impactNotes === undefined ? event.impact_notes : sheet.impactNotes || null;
  if (held === !!event.held_at && notes === event.impact_notes) return;
  if (event.ends_at > now) throw new ConflictException('Record impact after the session ends');
  if (!held && notes)
    throw new BadRequestException('Confirm the session was held before recording impact');
  await tx
    .update(events)
    .set({
      held_at: held ? (event.held_at ?? now) : null,
      impact_notes: notes,
      updated_at: now,
    })
    .where(eq(events.id, event.id));
}

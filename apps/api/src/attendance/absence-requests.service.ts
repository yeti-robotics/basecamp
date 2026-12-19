import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { OwnAbsenceRequests, PendingAbsenceRequest } from '@repo/contracts/absences';
import type { AbsenceDecision } from '@repo/contracts/forms';
import { and, asc, desc, eq, isNull, ne, notExists } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  absenceRequests,
  attendance,
  attendanceAudit,
  events,
  user,
} from '../database/schema/index.js';
import { RosterService } from '../roster/roster.service.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { snapshot } from './attendance-records.service.js';

const requestDetails = {
  id: absenceRequests.id,
  eventName: events.name,
  timeZone: events.time_zone,
  startsAt: events.starts_at,
  reason: absenceRequests.reason,
  decision: absenceRequests.decision,
};

function requiredMeeting() {
  return and(
    eq(events.status, 'scheduled'),
    eq(events.hour_category, 'meeting'),
    ne(events.event_type, 'extra_meeting'),
  );
}

@Injectable()
export class AbsenceRequestsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly roster: RosterService,
    private readonly authorization: SeasonAuthorizationService,
  ) {}

  private async requestSeason(userId: string, now: Date) {
    const member = await this.roster.getOwnCurrent(userId, now);
    if (
      member?.state !== 'active' ||
      member.started_at > now ||
      member.joined_at > now ||
      (member.ended_at && member.ended_at <= now)
    )
      return null;
    return member.season_id;
  }

  async own(userId: string, now = new Date()): Promise<OwnAbsenceRequests<Date>> {
    const db = this.database.db;
    const seasonId = await this.requestSeason(userId, now);
    const requests = await db
      .select(requestDetails)
      .from(absenceRequests)
      .innerJoin(events, eq(events.id, absenceRequests.event_id))
      .where(eq(absenceRequests.user_id, userId))
      .orderBy(desc(absenceRequests.requested_at), desc(absenceRequests.id));

    const meetings =
      seasonId === null
        ? []
        : await db
            .select({
              id: events.id,
              name: events.name,
              timeZone: events.time_zone,
              startsAt: events.starts_at,
            })
            .from(events)
            .where(
              and(
                eq(events.season_id, seasonId),
                requiredMeeting(),
                notExists(
                  db
                    .select({ id: absenceRequests.id })
                    .from(absenceRequests)
                    .where(
                      and(
                        eq(absenceRequests.user_id, userId),
                        eq(absenceRequests.event_id, events.id),
                      ),
                    ),
                ),
                notExists(
                  db
                    .select({ id: attendance.id })
                    .from(attendance)
                    .where(
                      and(
                        eq(attendance.user_id, userId),
                        eq(attendance.event_id, events.id),
                        eq(attendance.status, 'excused'),
                      ),
                    ),
                ),
              ),
            )
            .orderBy(asc(events.starts_at), asc(events.id));

    return { canRequest: seasonId !== null, meetings, requests };
  }

  async submit(userId: string, eventId: number, reason: string, now = new Date()) {
    const seasonId = await this.requestSeason(userId, now);
    if (seasonId === null) throw new ForbiddenException('An active season membership is required');

    return this.database.db.transaction(async (tx) => {
      const [event] = await tx
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.id, eventId), eq(events.season_id, seasonId), requiredMeeting()))
        .for('update');
      if (!event)
        throw new BadRequestException('Choose a required meeting from the current season');

      const [excused] = await tx
        .select({ id: attendance.id })
        .from(attendance)
        .where(
          and(
            eq(attendance.user_id, userId),
            eq(attendance.event_id, eventId),
            eq(attendance.status, 'excused'),
          ),
        )
        .limit(1);
      if (excused) throw new ConflictException('This meeting is already excused');

      const [created] = await tx
        .insert(absenceRequests)
        .values({ user_id: userId, event_id: eventId, reason })
        .onConflictDoNothing({ target: [absenceRequests.user_id, absenceRequests.event_id] })
        .returning({ id: absenceRequests.id });
      if (!created)
        throw new ConflictException('You already requested an absence for this meeting');
      return created;
    });
  }

  async pending(actorId: string): Promise<PendingAbsenceRequest<Date>[]> {
    await this.requireReviewer(actorId);
    return this.database.db
      .select({
        ...requestDetails,
        userId: absenceRequests.user_id,
        name: user.name,
        preferredName: user.preferredName,
      })
      .from(absenceRequests)
      .innerJoin(events, eq(events.id, absenceRequests.event_id))
      .innerJoin(user, eq(user.id, absenceRequests.user_id))
      .where(isNull(absenceRequests.decision))
      .orderBy(asc(absenceRequests.requested_at), asc(absenceRequests.id));
  }

  async review(actorId: string, requestId: number, decision: AbsenceDecision) {
    await this.requireReviewer(actorId);
    return this.database.db.transaction(async (tx) => {
      const [entry] = await tx
        .select({ request: absenceRequests, event: events })
        .from(absenceRequests)
        .innerJoin(events, eq(events.id, absenceRequests.event_id))
        .where(eq(absenceRequests.id, requestId))
        .for('update');
      if (!entry) throw new NotFoundException('Absence request not found');
      const { request, event } = entry;
      if (request.decision)
        throw new ConflictException('This absence request was already reviewed');

      if (decision === 'approved') {
        if (
          event.status !== 'scheduled' ||
          event.hour_category !== 'meeting' ||
          event.event_type === 'extra_meeting'
        ) {
          throw new ConflictException('Only scheduled, required meetings can be excused');
        }
        const [existing] = await tx
          .select({ id: attendance.id })
          .from(attendance)
          .where(
            and(
              eq(attendance.user_id, request.user_id),
              eq(attendance.event_id, event.id),
              eq(attendance.status, 'excused'),
            ),
          )
          .limit(1);

        if (!existing) {
          const [record] = await tx
            .insert(attendance)
            .values({
              user_id: request.user_id,
              event_id: event.id,
              category: 'meeting',
              status: 'excused',
              checked_in_at: event.starts_at,
              checked_out_at: event.ends_at,
            })
            .returning();
          if (!record) throw new Error('Attendance insert did not return a row');
          await tx.insert(attendanceAudit).values({
            attendance_id: record.id,
            actor_user_id: actorId,
            subject_user_id: request.user_id,
            action: 'record_created',
            before: null,
            after: snapshot(record),
            reason: `Approved absence request #${request.id}`,
          });
        }
      }

      await tx
        .update(absenceRequests)
        .set({ decision, reviewed_by: actorId, reviewed_at: new Date() })
        .where(eq(absenceRequests.id, requestId));
      return { decision };
    });
  }

  private async requireReviewer(actorId: string) {
    if (!(await this.authorization.allows(actorId, 'attendance.manage'))) {
      throw new ForbiddenException('Only mentors and Team Admins can review absence requests');
    }
  }
}

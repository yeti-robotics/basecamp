import type { OutreachView } from '@repo/contracts/outreach';
import { and, asc, desc, eq, gt, isNotNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { DatabaseService } from '../database/database.service.js';
import {
  attendance,
  events,
  outreachPrograms,
  outreachRegistrations,
  outreachSwaps,
  season_memberships,
  seasons,
  user,
} from '../database/schema/index.js';
import { isStaff, isStudent, type OutreachService, type Transaction } from './outreach.service.js';

const creditedHours = sql<number>`coalesce(round(coalesce(${attendance.credited_seconds}, extract(epoch from (${attendance.checked_out_at} - ${attendance.checked_in_at}))) / 3600, 2), 0)::float8`;
const outgoingUser = alias(user, 'outgoing_user');
const incomingUser = alias(user, 'incoming_user');

export async function listOutreach(
  service: OutreachService,
  database: DatabaseService,
  actorId: string,
): Promise<OutreachView<Date>> {
  const db = database.db;
  const now = new Date();
  const current = await service.currentSeason(db, now);
  const role = current ? await service.role(db, actorId, current.id, now) : undefined;
  const canManage = isStaff(role);
  const available = db
    .select({
      id: events.id,
      programId: events.outreach_program_id,
      programAllowsSwaps: outreachPrograms.allow_swaps,
      scheduleId: events.outreach_schedule_id,
      isScheduleOverride: events.is_schedule_override,
      heldAt: events.held_at,
      impactNotes: canManage ? events.impact_notes : sql<null>`null`,
      seasonId: seasons.id,
      seasonName: seasons.name,
      name: events.name,
      description: events.description,
      location: events.location,
      timeZone: events.time_zone,
      startsAt: events.starts_at,
      endsAt: events.ends_at,
      status: events.status,
      // events_outreach_settings requires a deadline whenever capacity is present.
      capacity: sql<number>`${events.outreach_capacity}`,
      registrationClosesAt: sql`${events.registration_closes_at}`.mapWith(
        events.registration_closes_at,
      ),
      supervisorUserId: events.supervisor_user_id,
      supervisor: sql<string | null>`coalesce(${user.preferredName}, ${user.name})`,
      registeredAt: outreachRegistrations.registered_at,
      withdrawnAt: outreachRegistrations.withdrawn_at,
      attendanceOutcome: outreachRegistrations.attendance_outcome,
      creditedHours,
      registeredCount: sql<number>`(select count(*)::int from outreach_registrations r where r.event_id = ${events.id} and r.withdrawn_at is null)`,
    })
    .from(events)
    .innerJoin(seasons, eq(events.season_id, seasons.id))
    .leftJoin(outreachPrograms, eq(events.outreach_program_id, outreachPrograms.id))
    .leftJoin(user, eq(events.supervisor_user_id, user.id))
    .leftJoin(
      outreachRegistrations,
      and(
        eq(outreachRegistrations.event_id, events.id),
        eq(outreachRegistrations.user_id, actorId),
      ),
    )
    .leftJoin(attendance, eq(outreachRegistrations.attendance_id, attendance.id))
    .where(
      and(
        isNotNull(events.outreach_capacity),
        canManage
          ? undefined
          : or(
              isNotNull(outreachRegistrations.registered_at),
              sql`exists (
                  select 1 from ${outreachSwaps}
                  where ${outreachSwaps.event_id} = ${events.id}
                  and (${outreachSwaps.outgoing_user_id} = ${actorId}
                    or ${outreachSwaps.incoming_user_id} = ${actorId})
                )`,
              current && isStudent(role)
                ? and(
                    eq(events.season_id, current.id),
                    eq(events.status, 'scheduled'),
                    gt(events.starts_at, now),
                  )
                : sql`false`,
            ),
      ),
    )
    .orderBy(asc(events.starts_at), asc(events.id));
  const supervisors =
    current && canManage
      ? db
          .select({
            id: user.id,
            name: sql<string>`coalesce(${user.preferredName}, ${user.name})`,
          })
          .from(season_memberships)
          .innerJoin(user, eq(season_memberships.user_id, user.id))
          .where(
            and(
              service.activeMembership(current.id, now),
              sql`${user.banned} IS NOT TRUE`,
              or(eq(season_memberships.role, 'mentor'), eq(season_memberships.role, 'team_admin')),
            ),
          )
          .orderBy(asc(user.name))
      : [];
  const [opportunities, eligibleSupervisors, swaps] = await Promise.all([
    available,
    supervisors,
    listSwaps(db, actorId, current?.id, now),
  ]);
  return {
    seasonId: current?.id ?? null,
    canManage,
    canRegister: isStudent(role),
    opportunities,
    swaps,
    supervisors: eligibleSupervisors,
  };
}

async function listSwaps(
  tx: Transaction,
  actorId: string,
  seasonId: number | undefined,
  now: Date,
) {
  const rows = await tx
    .select({
      id: outreachSwaps.id,
      eventId: outreachSwaps.event_id,
      outgoingId: outreachSwaps.outgoing_user_id,
      outgoingName: sql<string>`coalesce(${outgoingUser.preferredName}, ${outgoingUser.name})`,
      incomingName: sql<string>`coalesce(${incomingUser.preferredName}, ${incomingUser.name})`,
      status: outreachSwaps.status,
      eventStatus: events.status,
      startsAt: events.starts_at,
      seasonId: events.season_id,
    })
    .from(outreachSwaps)
    .innerJoin(events, eq(events.id, outreachSwaps.event_id))
    .innerJoin(outgoingUser, eq(outgoingUser.id, outreachSwaps.outgoing_user_id))
    .innerJoin(incomingUser, eq(incomingUser.id, outreachSwaps.incoming_user_id))
    .where(
      or(eq(outreachSwaps.outgoing_user_id, actorId), eq(outreachSwaps.incoming_user_id, actorId)),
    )
    .orderBy(desc(outreachSwaps.id));
  return rows.map((row) => {
    const outgoing = row.outgoingId === actorId;
    const expired =
      row.eventStatus !== 'scheduled' || row.startsAt <= now || row.seasonId !== seasonId;
    return {
      id: row.id,
      eventId: row.eventId,
      direction: outgoing ? 'outgoing' : 'incoming',
      otherName: outgoing ? row.incomingName : row.outgoingName,
      status: row.status === 'pending' && expired ? 'expired' : row.status,
    } as const;
  });
}

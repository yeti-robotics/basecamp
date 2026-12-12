import { Injectable } from '@nestjs/common';
import { and, desc, eq, gt, gte, isNull, lte, or } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { attendance, hour_requirements } from '../database/schema/attendance.js';
import { events } from '../database/schema/events.js';
import { season_memberships, seasons } from '../database/schema/seasons.js';
import { getRequirementStatus } from './attendance.repository.js';
import { calculateMeetingProgress, calculateRecordedHours } from './attendance-progress.js';
import { attendanceThroughDate, scheduledMeetingEvents } from './attendance-queries.js';
import { visibleAttendance } from './attendance-records.service.js';

type AttendanceRecord = {
  id: number;
  category: 'meeting' | 'outreach';
  checkedInAt: Date;
  checkedOutAt: Date | null;
  name: string | null;
};

// Count completed sessions only; an open sign-in is shown as in progress.
export function completedHours(record: AttendanceRecord, start: Date, end: Date): number {
  if (!record.checkedOutAt) {
    return 0;
  }

  const milliseconds =
    Math.min(record.checkedOutAt.getTime(), end.getTime()) -
    Math.max(record.checkedInAt.getTime(), start.getTime());

  return Math.max(0, milliseconds / 3_600_000);
}

export type AttendanceOverview = Awaited<ReturnType<AttendanceOverviewService['overview']>>;

@Injectable()
export class AttendanceOverviewService {
  constructor(private readonly database: DatabaseService) {}

  async overview(userId: string, now = new Date()) {
    const db = this.database.db;
    const [season] = await db
      .select()
      .from(seasons)
      .where(and(lte(seasons.started_at, now), gte(seasons.ended_at, now)))
      .orderBy(desc(seasons.started_at))
      .limit(1);

    if (!season) {
      return {
        season: null,
        hours: { meeting: 0, outreach: 0, total: 0 },
        requirements: null,
        progress: null,
        recentActivity: [],
      };
    }

    const [records, memberships, meetings] = await Promise.all([
      db
        .select({
          id: attendance.id,
          category: attendance.category,
          checkedInAt: attendance.checked_in_at,
          checkedOutAt: attendance.checked_out_at,
          eventId: attendance.event_id,
          status: attendance.status,
          name: events.name,
          eventStatus: events.status,
        })
        .from(attendance)
        .leftJoin(events, eq(attendance.event_id, events.id))
        .where(
          and(
            eq(attendance.user_id, userId),
            visibleAttendance,
            attendanceThroughDate(season.started_at, now),
          ),
        )
        .orderBy(desc(attendance.checked_in_at), desc(attendance.id)),
      db
        .select()
        .from(season_memberships)
        .where(
          and(
            eq(season_memberships.user_id, userId),
            eq(season_memberships.season_id, season.id),
            eq(season_memberships.state, 'active'),
            lte(season_memberships.started_at, now),
            or(isNull(season_memberships.ended_at), gt(season_memberships.ended_at, now)),
            lte(season_memberships.joined_at, now),
            or(isNull(season_memberships.removed_at), gt(season_memberships.removed_at, now)),
          ),
        )
        .orderBy(desc(season_memberships.started_at))
        .limit(1),
      scheduledMeetingEvents(db, season.id),
    ]);

    const membership = memberships[0];
    const isStudent = membership?.role === 'student' || membership?.role === 'student_leader';
    const requirementStatus = isStudent && membership ? getRequirementStatus(membership) : null;

    const requirements = requirementStatus
      ? await db
          .select()
          .from(hour_requirements)
          .where(
            and(
              eq(hour_requirements.season_id, season.id),
              eq(hour_requirements.status, requirementStatus),
            ),
          )
      : [];
    const requiredHours = (category: 'meeting' | 'outreach', isLeader: boolean) =>
      requirements.find((row) => row.category === category && row.is_leader === isLeader)
        ?.required_hours ?? null;
    const meetingRequirements = {
      member: requiredHours('meeting', false),
      leadership: requiredHours('meeting', true),
    };
    // Student Leaders are measured against the leadership meeting target.
    const track = membership?.role === 'student_leader' ? 'leadership' : 'member';

    const hours = calculateRecordedHours(records, season.started_at, now);
    const progress = calculateMeetingProgress(meetings, records, now);

    return {
      season: { id: season.id, name: season.name },
      hours,
      requirements: membership
        ? {
            meeting: isStudent ? meetingRequirements[track] : null,
            outreach: isStudent
              ? (requiredHours('outreach', false) ??
                (requirementStatus === 'rookie'
                  ? 50
                  : requirementStatus === 'veteran'
                    ? 100
                    : null))
              : null,
            track,
          }
        : null,
      progress: isStudent
        ? progress
        : { ...progress, expectedHours: { member: null, leadership: null } },
      recentActivity: records.slice(0, 5).map((record) => ({
        id: record.id,
        category: record.category,
        status: record.status,
        name: record.name ?? (record.category === 'meeting' ? 'Team meeting' : 'Outreach event'),
        checkedInAt: record.checkedInAt.toISOString(),
        checkedOutAt: record.checkedOutAt?.toISOString() ?? null,
        hours:
          record.status === 'excused' || record.eventStatus === 'cancelled'
            ? 0
            : completedHours(record, season.started_at, now),
      })),
    };
  }
}

import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { hour_requirements } from '../database/schema/attendance.js';
import { season_memberships } from '../database/schema/seasons.js';
import { loadOverrides, loadRules } from '../seasons/requirements.js';
import { getRequirementStatus } from './attendance.repository.js';
import { attendanceSeason, scheduledMeetingEvents } from './attendance-queries.js';
import { activeMembership, attendanceHistory, evaluateProgress } from './eligibility.js';

type AttendanceRecord = {
  id: number;
  category: 'meeting' | 'outreach';
  checkedInAt: Date;
  checkedOutAt: Date | null;
  creditedSeconds?: number | null;
  name: string | null;
};

// Count completed sessions only; an open sign-in is shown as in progress.
export function completedHours(record: AttendanceRecord, start: Date, end: Date): number {
  if (record.creditedSeconds != null) {
    return record.checkedInAt >= start && record.checkedInAt <= end
      ? record.creditedSeconds / 3600
      : 0;
  }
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
    const season = await attendanceSeason(db, now);

    if (!season) {
      return {
        season: null,
        hours: { meeting: 0, outreach: 0, total: 0 },
        requirements: null,
        eligibility: null,
        progress: null,
        recentActivity: [],
      };
    }

    const [records, memberships, meetings] = await Promise.all([
      attendanceHistory(db, [userId], season.started_at, now),
      db
        .select()
        .from(season_memberships)
        .where(and(eq(season_memberships.user_id, userId), activeMembership(season.id, now)))
        .limit(1),
      scheduledMeetingEvents(db, season.id),
    ]);

    const membership = memberships[0];
    const isStudent = membership?.role === 'student' || membership?.role === 'student_leader';
    const requirementStatus = isStudent && membership ? getRequirementStatus(membership) : null;

    const [rules, overrides, meetingTargets] = requirementStatus
      ? await Promise.all([
          loadRules(db, season.id),
          loadOverrides(db, season.id, userId),
          db
            .select()
            .from(hour_requirements)
            .where(
              and(
                eq(hour_requirements.season_id, season.id),
                eq(hour_requirements.status, requirementStatus),
                eq(hour_requirements.category, 'meeting'),
              ),
            ),
        ])
      : ([[], new Map<string, boolean | null>(), []] as const);

    const { hours, progress, track, eligibility } = evaluateProgress(
      membership,
      records,
      meetings,
      season.started_at,
      now,
      rules,
      overrides.get(userId) ?? null,
    );
    return {
      season: { id: season.id, name: season.name },
      hours,
      requirements: membership
        ? {
            meeting:
              meetingTargets.find((row) => row.is_leader === (track === 'leadership'))
                ?.required_hours ?? null,
            outreach:
              eligibility?.results.find((rule) => rule.metric === 'outreach')?.threshold ?? null,
            track,
          }
        : null,
      eligibility,
      progress,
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

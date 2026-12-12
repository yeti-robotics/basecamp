import { and, desc, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import type { AppDatabase } from '../database/database.service.js';
import { attendance, events, season_memberships, seasons, user } from '../database/schema/index.js';
import { loadOverrides, loadRules, type Rule } from '../seasons/requirements.js';
import { MS_PER_HOUR } from './attendance.constants.js';
import {
  calculateMeetingProgress,
  calculateRecordedTime,
  displayHours,
  type ProgressMeeting,
  type ProgressRecord,
} from './attendance-progress.js';
import { attendanceThroughDate, scheduledMeetingEvents } from './attendance-queries.js';
import { visibleAttendance } from './attendance-record-reads.service.js';

type Member = Pick<
  typeof season_memberships.$inferSelect,
  'role' | 'student_experience' | 'leadership_at_start'
>;

export type Eligibility = {
  eligible: boolean;
  calculatedEligible: boolean;
  override: boolean | null;
  results: (Rule & { actual: number; met: boolean })[];
};

const operators = {
  gte: (actual: number, threshold: number) => actual >= threshold,
};

export function evaluateProgress(
  membership: Member | undefined,
  records: ProgressRecord[],
  meetings: ProgressMeeting[],
  start: Date,
  now: Date,
  rules: readonly Rule[],
  override: boolean | null,
) {
  const student = membership?.role === 'student' || membership?.role === 'student_leader';
  const track = membership?.leadership_at_start ? ('leadership' as const) : ('member' as const);
  const time = calculateRecordedTime(records, start, now);
  const hours = displayHours(time);
  const { eligibleMilliseconds, ...progress } = calculateMeetingProgress(
    meetings,
    records,
    now,
    student ? rules : [],
  );
  if (!student)
    return { hours, progress: { ...progress, remainingSeconds: 0 }, track, eligibility: null };

  // Compare raw credit, never rounded dashboard hours. With nothing due yet the
  // attendance requirement is satisfied, including when all meetings were excused.
  const actuals = {
    attendance: eligibleMilliseconds ? (time.meeting * 100) / eligibleMilliseconds : 100,
    outreach: time.outreach / MS_PER_HOUR,
  };
  const results = rules
    .filter(
      (rule) =>
        rule.enabled &&
        (rule.audience === track || rule.audience === membership.student_experience),
    )
    .map((rule) => {
      const actual = actuals[rule.metric];
      return { ...rule, actual, met: operators[rule.operator](actual, rule.threshold) };
    });
  const calculatedEligible = results.every((result) => result.met);
  const eligibility: Eligibility = {
    eligible: override ?? calculatedEligible,
    calculatedEligible,
    override,
    results,
  };
  // A one-second miss can round to identical earned and expected hours.
  // Determine the shortfall from raw time and the same rule result on every surface.
  const attendanceResult = results.find((result) => result.metric === 'attendance');
  let remainingSeconds = 0;
  if (attendanceResult?.met === false) {
    const basisPoints = Math.round(attendanceResult.threshold * 100);
    const requiredMs = (eligibleMilliseconds * basisPoints) / 10_000;
    remainingSeconds = Math.ceil((requiredMs - time.meeting) / 1000);
  }
  return { hours, progress: { ...progress, remainingSeconds }, track, eligibility };
}

export function activeMembership(seasonId: number, now: Date) {
  return and(
    eq(season_memberships.season_id, seasonId),
    eq(season_memberships.state, 'active'),
    lte(season_memberships.started_at, now),
    lte(season_memberships.joined_at, now),
    or(isNull(season_memberships.ended_at), gt(season_memberships.ended_at, now)),
    or(isNull(season_memberships.removed_at), gt(season_memberships.removed_at, now)),
  );
}

export function attendanceHistory(db: AppDatabase, userIds: string[], start: Date, now: Date) {
  return db
    .select({
      id: attendance.id,
      userId: attendance.user_id,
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
        inArray(attendance.user_id, userIds),
        visibleAttendance,
        attendanceThroughDate(start, now),
      ),
    )
    .orderBy(desc(attendance.checked_in_at), desc(attendance.id));
}

export async function studentProgress(
  db: AppDatabase,
  season: Pick<typeof seasons.$inferSelect, 'id' | 'started_at'>,
  now: Date,
) {
  const [members, meetings, rules, overrides] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        preferredName: user.preferredName,
        role: season_memberships.role,
        student_experience: season_memberships.student_experience,
        leadership_at_start: season_memberships.leadership_at_start,
      })
      .from(season_memberships)
      .innerJoin(user, eq(user.id, season_memberships.user_id))
      .where(activeStudent(season.id, now)),
    scheduledMeetingEvents(db, season.id),
    loadRules(db, season.id),
    loadOverrides(db, season.id),
  ]);
  if (!members.length) return [];
  const records = await attendanceHistory(
    db,
    members.map((member) => member.id),
    season.started_at,
    now,
  );
  const byUser = new Map<string, ProgressRecord[]>();
  for (const record of records) {
    if (!record.userId) continue;
    const group = byUser.get(record.userId);
    if (group) group.push(record);
    else byUser.set(record.userId, [record]);
  }
  return members.map((member) => ({
    member,
    ...evaluateProgress(
      member,
      byUser.get(member.id) ?? [],
      meetings,
      season.started_at,
      now,
      rules,
      overrides.get(member.id) ?? null,
    ),
  }));
}

export function activeStudent(seasonId: number, now: Date) {
  return and(
    activeMembership(seasonId, now),
    inArray(season_memberships.role, ['student', 'student_leader']),
    or(isNull(user.banned), eq(user.banned, false)),
  );
}

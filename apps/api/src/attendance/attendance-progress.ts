import type { AttendanceRecordSnapshot, MeetingStats } from '@repo/contracts/attendance';
import type { Rule } from '../seasons/requirements.js';
import { MS_PER_HOUR } from './attendance.constants.js';

/** A non-cancelled event in the season that counts toward meeting hours. */
export interface ProgressMeeting {
  id: number;
  startsAt: Date;
  endsAt: Date;
  /** Extra meetings are optional and do not increase a student's required meeting schedule. */
  required: boolean;
}

export interface ProgressRecord extends Omit<AttendanceRecordSnapshot<Date>, 'userId'> {
  automaticCredit?: boolean;
  creditedSeconds?: number | null;
  /** A record attached to a cancelled event is not attendance credit. */
  eventStatus?: 'scheduled' | 'cancelled' | null;
}

export interface MeetingProgress extends MeetingStats {
  eligibleMilliseconds: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function meetingDuration(meeting: ProgressMeeting): number {
  return Math.max(0, meeting.endsAt.getTime() - meeting.startsAt.getTime());
}

export function recordCoversMeeting(record: ProgressRecord, meeting: ProgressMeeting): boolean {
  if (record.eventStatus === 'cancelled') return false;
  if (record.eventId !== null) return record.eventId === meeting.id;
  // An estimated end grants hours but is not evidence of presence at a later meeting.
  if (!record.checkedOutAt || record.automaticCredit) {
    return record.checkedInAt >= meeting.startsAt && record.checkedInAt < meeting.endsAt;
  }
  return record.checkedInAt < meeting.endsAt && record.checkedOutAt > meeting.startsAt;
}

export type MeetingOutcome = 'attended' | 'excused' | 'missed';

export function meetingOutcome(
  meeting: ProgressMeeting,
  records: ProgressRecord[],
): MeetingOutcome {
  let excused = false;
  for (const record of records) {
    if (record.category !== 'meeting' || !recordCoversMeeting(record, meeting)) continue;
    if (record.status !== 'excused') return 'attended';
    excused = true;
  }
  return excused ? 'excused' : 'missed';
}

/**
 * Total completed, non-excused attendance time, unioning overlaps within each category.
 * Open sessions remain uncredited until they are signed out or receive the existing
 * forgotten-sign-out credit.
 */
export function calculateRecordedTime(records: ProgressRecord[], start: Date, end: Date) {
  const totalFor = (category: ProgressRecord['category']) => {
    const intervals = records
      .filter(
        (record) =>
          record.category === category &&
          record.creditedSeconds == null &&
          record.status !== 'excused' &&
          record.eventStatus !== 'cancelled' &&
          record.checkedOutAt !== null,
      )
      .map((record) => ({
        start: Math.max(start.getTime(), record.checkedInAt.getTime()),
        end: Math.min(end.getTime(), record.checkedOutAt!.getTime()),
      }))
      .filter((interval) => interval.end > interval.start)
      .sort((a, b) => a.start - b.start || a.end - b.end);

    let milliseconds = 0;
    let creditedThrough = start.getTime();
    for (const interval of intervals) {
      milliseconds += Math.max(0, interval.end - Math.max(creditedThrough, interval.start));
      creditedThrough = Math.max(creditedThrough, interval.end);
    }
    return milliseconds;
  };

  // Imported totals are independent credits on a date, not overlapping visits.
  const durationCredit = records.reduce((sum, record) => {
    if (
      record.category !== 'outreach' ||
      record.status !== 'manual' ||
      record.eventStatus === 'cancelled' ||
      !record.creditedSeconds ||
      record.checkedInAt < start ||
      record.checkedInAt > end
    )
      return sum;
    return sum + record.creditedSeconds * 1000;
  }, 0);
  const meeting = totalFor('meeting');
  const outreach = totalFor('outreach') + durationCredit;
  return { meeting, outreach };
}

export function displayHours(time: ReturnType<typeof calculateRecordedTime>) {
  const meeting = round2(time.meeting / MS_PER_HOUR);
  const outreach = round2(time.outreach / MS_PER_HOUR);
  return { meeting, outreach, total: round2(meeting + outreach) };
}

export function calculateRecordedHours(records: ProgressRecord[], start: Date, end: Date) {
  return displayHours(calculateRecordedTime(records, start, end));
}

/**
 * Compares a member's meeting attendance with required meetings completed so far this season.
 * Optional extra meetings add recorded hours but do not change required pace. Excused required
 * meetings are removed before applying the season's member and student leader targets.
 */
export function calculateMeetingProgress(
  meetings: ProgressMeeting[],
  records: ProgressRecord[],
  now: Date,
  rules: readonly Rule[],
): MeetingProgress {
  // Resolve overlapping schedules once, using the same tie-break as missedCheckout.
  const byLatestStart = [...meetings].sort((a, b) => +b.startsAt - +a.startsAt || b.id - a.id);
  const visits = records.map((record) => {
    if (
      record.category !== 'meeting' ||
      record.eventId !== null ||
      (record.checkedOutAt && !record.automaticCredit)
    )
      return record;
    const match = byLatestStart.find((meeting) => recordCoversMeeting(record, meeting));
    return match ? { ...record, eventId: match.id } : record;
  });
  const counts = { attended: 0, excused: 0, missed: 0 };
  let scheduledTime = 0;
  let completedTime = 0;
  let eligibleMilliseconds = 0;
  for (const meeting of meetings) {
    if (!meeting.required) continue;
    const duration = meetingDuration(meeting);
    scheduledTime += duration;
    if (meeting.endsAt > now) continue;
    const status = meetingOutcome(meeting, visits);
    counts[status]++;
    completedTime += duration;
    if (status !== 'excused') eligibleMilliseconds += duration;
  }

  function expectedHours(audience: 'member' | 'leadership') {
    const rule = rules.find(
      (rule) => rule.enabled && rule.metric === 'attendance' && rule.audience === audience,
    );
    return rule ? round2((eligibleMilliseconds * rule.threshold) / (100 * MS_PER_HOUR)) : null;
  }

  return {
    completedMeetings: counts.attended + counts.excused + counts.missed,
    attendedMeetings: counts.attended,
    excusedMeetings: counts.excused,
    missedMeetings: counts.missed,
    completedMeetingHours: round2(completedTime / MS_PER_HOUR),
    scheduledMeetingHours: round2(scheduledTime / MS_PER_HOUR),
    eligibleMilliseconds,
    expectedHours: {
      member: expectedHours('member'),
      leadership: expectedHours('leadership'),
    },
  };
}

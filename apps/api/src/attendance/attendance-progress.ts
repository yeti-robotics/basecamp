import type { Rule } from '../seasons/requirements.js';
import { EXPIRED_SESSION_THRESHOLD_MS, MS_PER_HOUR } from './attendance.constants.js';

/** A non-cancelled event in the season that counts toward meeting hours. */
export interface ProgressMeeting {
  id: number;
  startsAt: Date;
  endsAt: Date;
  /** Extra meetings are optional and do not increase a student's required meeting schedule. */
  required: boolean;
}

export interface ProgressRecord {
  eventId: number | null;
  category: 'meeting' | 'outreach';
  status: 'normal' | 'manual' | 'excused';
  checkedInAt: Date;
  checkedOutAt: Date | null;
  /** A record attached to a cancelled event is not attendance credit. */
  eventStatus?: 'scheduled' | 'cancelled' | null;
}

export interface MeetingProgress {
  completedMeetings: number;
  attendedMeetings: number;
  excusedMeetings: number;
  missedMeetings: number;
  completedMeetingHours: number;
  scheduledMeetingHours: number;
  eligibleMilliseconds: number;
  expectedHours: { member: number | null; leadership: number | null };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function meetingDuration(meeting: ProgressMeeting): number {
  return Math.max(0, meeting.endsAt.getTime() - meeting.startsAt.getTime());
}

// An open sign-in is treated as lasting until it would expire, so a forgotten sign-out
// still counts for the meeting it started in but not for every meeting after it.
function recordEnd(record: ProgressRecord): Date {
  return (
    record.checkedOutAt ?? new Date(record.checkedInAt.getTime() + EXPIRED_SESSION_THRESHOLD_MS)
  );
}

export function recordCoversMeeting(record: ProgressRecord, meeting: ProgressMeeting): boolean {
  if (record.eventStatus === 'cancelled') return false;
  if (record.eventId !== null) return record.eventId === meeting.id;
  return record.checkedInAt < meeting.endsAt && recordEnd(record) > meeting.startsAt;
}

export type MeetingOutcome = 'attended' | 'excused' | 'missed';

export function meetingOutcome(
  meeting: ProgressMeeting,
  records: ProgressRecord[],
): MeetingOutcome {
  const covering = records.filter(
    (record) =>
      record.category === 'meeting' &&
      record.status !== 'excused' &&
      recordCoversMeeting(record, meeting),
  );
  if (covering.length > 0) return 'attended';
  if (
    records.some(
      (record) =>
        record.category === 'meeting' &&
        record.status === 'excused' &&
        recordCoversMeeting(record, meeting),
    )
  ) {
    return 'excused';
  }
  return 'missed';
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
    let current: { start: number; end: number } | undefined;
    for (const interval of intervals) {
      if (!current || interval.start > current.end) {
        if (current) milliseconds += current.end - current.start;
        current = interval;
      } else {
        current.end = Math.max(current.end, interval.end);
      }
    }
    if (current) milliseconds += current.end - current.start;
    return milliseconds;
  };

  const meeting = totalFor('meeting');
  const outreach = totalFor('outreach');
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
  const requiredMeetings = meetings.filter((meeting) => meeting.required);
  const completed = requiredMeetings.filter((meeting) => meeting.endsAt <= now);
  const scheduledTime = requiredMeetings.reduce(
    (total, meeting) => total + meetingDuration(meeting),
    0,
  );
  const completedTime = completed.reduce((total, meeting) => total + meetingDuration(meeting), 0);
  const outcomes = completed.map((meeting) => ({
    status: meetingOutcome(meeting, records),
    duration: meetingDuration(meeting),
  }));
  const eligibleMilliseconds = outcomes.reduce(
    (total, outcome) => total + (outcome.status === 'excused' ? 0 : outcome.duration),
    0,
  );

  function expectedHours(audience: 'member' | 'leadership') {
    const rule = rules.find(
      (rule) => rule.enabled && rule.metric === 'attendance' && rule.audience === audience,
    );
    return rule ? round2((eligibleMilliseconds * rule.threshold) / (100 * MS_PER_HOUR)) : null;
  }

  return {
    completedMeetings: completed.length,
    attendedMeetings: outcomes.filter((outcome) => outcome.status === 'attended').length,
    excusedMeetings: outcomes.filter((outcome) => outcome.status === 'excused').length,
    missedMeetings: outcomes.filter((outcome) => outcome.status === 'missed').length,
    completedMeetingHours: round2(completedTime / MS_PER_HOUR),
    scheduledMeetingHours: round2(scheduledTime / MS_PER_HOUR),
    eligibleMilliseconds,
    expectedHours: {
      member: expectedHours('member'),
      leadership: expectedHours('leadership'),
    },
  };
}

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

export interface MeetingRequirements {
  member: number | null;
  leadership: number | null;
}

export interface MeetingProgress {
  completedMeetings: number;
  attendedMeetings: number;
  excusedMeetings: number;
  missedMeetings: number;
  completedMeetingHours: number;
  scheduledMeetingHours: number;
  expectedHours: MeetingRequirements;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function hoursBetween(start: Date, end: Date): number {
  return Math.max(0, (end.getTime() - start.getTime()) / MS_PER_HOUR);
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
export function calculateRecordedHours(
  records: ProgressRecord[],
  start: Date,
  end: Date,
): { meeting: number; outreach: number; total: number } {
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
    return round2(milliseconds / MS_PER_HOUR);
  };

  const meeting = totalFor('meeting');
  const outreach = totalFor('outreach');
  return { meeting, outreach, total: round2(meeting + outreach) };
}

/**
 * Compares a member's meeting attendance with required meetings completed so far this season.
 * Optional extra meetings add recorded hours but do not change required pace. Excused required
 * meetings reduce the expected-hours target for the elapsed portion of the schedule.
 */
export function calculateMeetingProgress(
  meetings: ProgressMeeting[],
  records: ProgressRecord[],
  requirements: MeetingRequirements,
  now: Date,
): MeetingProgress {
  const requiredMeetings = meetings.filter((meeting) => meeting.required);
  const completed = requiredMeetings.filter((meeting) => meeting.endsAt <= now);
  const scheduledMeetingHours = requiredMeetings.reduce(
    (total, meeting) => total + hoursBetween(meeting.startsAt, meeting.endsAt),
    0,
  );
  const completedMeetingHours = completed.reduce(
    (total, meeting) => total + hoursBetween(meeting.startsAt, meeting.endsAt),
    0,
  );
  const excusedHours = completed.reduce(
    (total, meeting) =>
      total +
      (meetingOutcome(meeting, records) === 'excused'
        ? hoursBetween(meeting.startsAt, meeting.endsAt)
        : 0),
    0,
  );
  const eligibleShare =
    scheduledMeetingHours > 0
      ? Math.max(0, completedMeetingHours - excusedHours) / scheduledMeetingHours
      : 0;
  const expected = (required: number | null) =>
    required === null ? null : round2(Math.min(required, required * eligibleShare));

  const outcomes = completed.map((meeting) => meetingOutcome(meeting, records));
  return {
    completedMeetings: completed.length,
    attendedMeetings: outcomes.filter((outcome) => outcome === 'attended').length,
    excusedMeetings: outcomes.filter((outcome) => outcome === 'excused').length,
    missedMeetings: outcomes.filter((outcome) => outcome === 'missed').length,
    completedMeetingHours: round2(completedMeetingHours),
    scheduledMeetingHours: round2(scheduledMeetingHours),
    expectedHours: {
      member: expected(requirements.member),
      leadership: expected(requirements.leadership),
    },
  };
}

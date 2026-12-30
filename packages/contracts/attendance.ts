import type { Rule } from './forms.js';

export type { Rule } from './forms.js';

export type Eligibility = {
  eligible: boolean;
  calculatedEligible: boolean;
  override: boolean | null;
  results: (Rule & { actual: number; met: boolean })[];
};

export type RosterEligibility = Eligibility & { noMeetings: boolean };

export type AttendanceStatus = 'normal' | 'manual' | 'excused';

// Nest serializes Date values to ISO strings at the HTTP boundary.
export interface AttendanceRecordSnapshot<Time = string> {
  userId: string | null;
  checkedInAt: Time;
  checkedOutAt: Time | null;
  category: 'meeting' | 'outreach';
  eventId: number | null;
  status: AttendanceStatus;
}

export interface AttendanceRecord<Time = string> extends AttendanceRecordSnapshot<Time> {
  id: number;
  memberName: string | null;
  memberImage: string | null;
  eventName: string | null;
  hours: number;
  edited: boolean;
  session: 'active' | 'missing' | null;
}

export interface AttendanceRecordList<Time = string> {
  records: AttendanceRecord<Time>[];
  truncated: boolean;
}

export interface AttendanceRecordFilter {
  q?: string;
  from?: string;
  to?: string;
  status?: string;
  session?: string;
}

export type MeetingHistory<Time = string> = {
  records: (Pick<
    AttendanceRecord<Time>,
    'id' | 'status' | 'checkedInAt' | 'checkedOutAt' | 'category' | 'hours'
  > & {
    name: string | null;
    session?: AttendanceRecord['session'];
    cancelled: boolean;
  })[];
  hasMore: boolean;
};

export type AttendanceSession = { checkedInAt: string | null; missingSignOut?: boolean };

export type AttendanceCreditRules = {
  staleMinutes: number;
  creditMinutes: number;
  meetingPercent: number | null;
};

export type AttendanceSettings<Time = string> = {
  creditRules: AttendanceCreditRules;
  displayPasswordConfigured: boolean;
  updatedAt: Time | null;
  updatedBy: { name: string } | null;
};

export interface MeetingStats {
  completedMeetings: number;
  attendedMeetings: number;
  excusedMeetings: number;
  missedMeetings: number;
  completedMeetingHours: number;
  scheduledMeetingHours: number;
  expectedHours: { member: number | null; leadership: number | null };
}

export type AttendanceOverview = {
  eligibility?: Eligibility | null;
  season: { id: number; name: string } | null;
  hours: { meeting: number; outreach: number; total: number };
  /** `meeting` is the target that applies to this member; `track` says which one it is. */
  requirements: {
    meeting: number | null;
    outreach: number | null;
    track?: 'member' | 'leadership';
  } | null;
  /** Finished meetings this season compared with the member's attendance. */
  progress?: (MeetingStats & { remainingSeconds?: number }) | null;
  recentActivity: {
    session?: AttendanceRecord['session'];
    id: number;
    category: AttendanceRecord['category'];
    status?: AttendanceStatus;
    name: string;
    checkedInAt: string;
    checkedOutAt: string | null;
    hours: number;
  }[];
};

export type Progress = {
  id: string;
  name: string;
  leader: boolean;
  earned: number;
  required: number;
  behind: number;
  eligibility?: RosterEligibility;
};

export type AttendanceSnapshot<T = string> = {
  at: T;
  members: { id: string; name: string; checkedInAt: T }[];
};

export type CurrentMeetingAttendance = {
  activeMeeting: boolean;
  members: { name: string; signedIn: boolean }[];
};

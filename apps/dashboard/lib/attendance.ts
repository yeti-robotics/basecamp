import type { OwnAbsenceRequests, PendingAbsenceRequest } from './absence-requests';
import { apiFetch, apiReadJson } from './api-server';
import { readSession, type SessionSnapshot, unavailableSession } from './attendance-session';
import type { Eligibility, RosterEligibility } from './eligibility';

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
  progress?: {
    remainingSeconds?: number;
    completedMeetings: number;
    attendedMeetings: number;
    excusedMeetings: number;
    missedMeetings: number;
    completedMeetingHours: number;
    scheduledMeetingHours: number;
    expectedHours: { member: number | null; leadership: number | null };
  } | null;
  recentActivity: {
    id: number;
    category: 'meeting' | 'outreach';
    status?: 'normal' | 'manual' | 'excused';
    name: string;
    checkedInAt: string;
    checkedOutAt: string | null;
    hours: number;
  }[];
};

type MeetingHistory = {
  records: {
    id: number;
    name: string | null;
    status: 'normal' | 'manual' | 'excused';
    cancelled: boolean;
    checkedInAt: string;
    checkedOutAt: string | null;
  }[];
  hasMore: boolean;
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

async function readAttendance<T>(resource: string): Promise<T | null> {
  try {
    const response = await apiFetch(`/api/attendance/${resource}`);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export async function getAttendanceOverview() {
  const result = await apiReadJson<AttendanceOverview>('/api/attendance/overview');
  return result.kind === 'success' ? result.data : null;
}

export function getMeetingHistory(page: number) {
  return readAttendance<MeetingHistory>(`records/mine?category=meeting&page=${page}`);
}

export function getOwnAbsenceRequests() {
  return readAttendance<OwnAbsenceRequests>('absence-requests');
}

export function getPendingAbsenceRequests() {
  return readAttendance<PendingAbsenceRequest[]>('absence-requests/pending');
}

export async function getMemberProgress(): Promise<
  { status: 'ok'; members: Progress[] } | { status: 'forbidden' | 'unavailable' }
> {
  try {
    const response = await apiFetch('/api/attendance/member-progress');
    if (response.status === 403) return { status: 'forbidden' };
    if (response.ok) {
      const members = await response.json();
      if (Array.isArray(members)) return { status: 'ok', members };
    }
  } catch {
    // Keep protected details behind a successful report response.
  }
  return { status: 'unavailable' };
}

export async function getAttendanceSession(): Promise<SessionSnapshot> {
  try {
    const data = await readSession(await apiFetch('/api/attendance/session'));
    return { data, updatedAt: Date.now() };
  } catch {
    return { data: unavailableSession, updatedAt: Date.now() };
  }
}

import type {
  AttendanceOverview,
  AttendanceSnapshot,
  CurrentMeetingAttendance,
  MeetingHistory,
  Progress,
} from '@repo/contracts/attendance';
import type { OwnAbsenceRequests, PendingAbsenceRequest } from './absence-requests';
import { apiFetch, apiReadJson, readOptional } from './api-server';
import { readSession, type SessionSnapshot, unavailableSession } from './attendance-session';

export type { AttendanceOverview, Progress } from '@repo/contracts/attendance';

export function getAttendanceOverview() {
  return readOptional<AttendanceOverview>('/api/attendance/overview');
}

export function getMeetingHistory(page: number) {
  return readOptional<MeetingHistory>(`/api/attendance/records/mine?category=meeting&page=${page}`);
}

export function getOwnAbsenceRequests() {
  return readOptional<OwnAbsenceRequests>('/api/attendance/absence-requests');
}

export function getPendingAbsenceRequests() {
  return readOptional<PendingAbsenceRequest[]>('/api/attendance/absence-requests/pending');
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

export async function getPresentMembers(at?: string) {
  try {
    const response = await apiFetch(
      `/api/attendance/records/present${at ? `?at=${encodeURIComponent(at)}` : ''}`,
    );
    if (response.status === 403) return 'forbidden';
    if (response.ok) return (await response.json()) as AttendanceSnapshot;
  } catch {
    // A failed read must never appear to be an empty facility.
  }
  return 'unavailable';
}

export async function getCurrentMeetingAttendance() {
  const result = await apiReadJson<CurrentMeetingAttendance>(
    '/api/attendance/records/current-meeting',
  );
  if (result.kind === 'success') return { data: result.data, updatedAt: Date.now() };
  if (result.kind === 'http' && result.status === 403) return 'forbidden';
  return 'unavailable';
}

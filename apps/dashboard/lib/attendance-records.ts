import type {
  AttendanceRecordList,
  AttendanceRecordFilter as AttendanceRecordSearch,
  AttendanceRecordSnapshot,
} from '@repo/contracts/attendance';

import { apiFetch } from './api-server';

export type {
  AttendanceRecord,
  AttendanceRecordFilter as AttendanceRecordSearch,
  AttendanceRecordList,
  AttendanceRecordSnapshot,
  AttendanceStatus,
} from '@repo/contracts/attendance';

import { Temporal } from '@js-temporal/polyfill';
import { TEAM_TIME_ZONE } from '@/lib/team-time-zone';
export const ATTENDANCE_TIME_ZONE = TEAM_TIME_ZONE;

export interface AttendanceHistoryEntry {
  id: number;
  action:
    | 'record_created'
    | 'record_updated'
    | 'mentor_signed_in'
    | 'mentor_signed_out'
    | 'stale_session_credited';
  actorName: string | null;
  before: AttendanceRecordSnapshot | null;
  after: AttendanceRecordSnapshot | null;
  reason: string;
  createdAt: string;
}

export type AttendanceRecordsResult = AttendanceRecordList | 'forbidden' | null;

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export function dayBoundary(day: string, edge: 'start' | 'end', timeZone = ATTENDANCE_TIME_ZONE) {
  if (!datePattern.test(day)) return null;
  try {
    const date = Temporal.PlainDate.from(day);
    const boundary = edge === 'start' ? date : date.add({ days: 1 });
    return new Date(
      boundary.toZonedDateTime(timeZone).epochMilliseconds - (edge === 'end' ? 1 : 0),
    );
  } catch {
    return null;
  }
}

export function recordQuery(
  search: AttendanceRecordSearch,
  zone = TEAM_TIME_ZONE,
): URLSearchParams {
  const query = new URLSearchParams();
  const q = search.q?.trim();
  if (q) query.set('q', q);
  const from = search.from ? dayBoundary(search.from, 'start', zone) : null;
  if (from) query.set('from', from.toISOString());
  const to = search.to ? dayBoundary(search.to, 'end', zone) : null;
  if (to) query.set('to', to.toISOString());
  if (search.status === 'normal' || search.status === 'manual' || search.status === 'excused') {
    query.set('status', search.status);
  }
  if (search.session === 'active' || search.session === 'missing') {
    query.set('session', search.session);
  }
  return query;
}

export async function getAttendanceRecords(
  search: AttendanceRecordSearch,
  zone = TEAM_TIME_ZONE,
): Promise<AttendanceRecordsResult> {
  const query = recordQuery(search, zone).toString();
  try {
    const response = await apiFetch(`/api/attendance/records${query ? `?${query}` : ''}`);
    if (response.status === 403) return 'forbidden';
    if (!response.ok) return null;
    return (await response.json()) as AttendanceRecordList;
  } catch (error) {
    console.error('Failed to load attendance records:', error);
    return null;
  }
}

import type { Mark, OutreachOpportunity } from '@repo/contracts/outreach';

export type { Mark, Membership, Program, ProgramsView } from '@repo/contracts/outreach';

export function approvedHours(marks: Pick<Mark, 'creditedHours'>[]) {
  return Number(marks.reduce((sum, m) => sum + m.creditedHours, 0).toFixed(2));
}

export function activeVolunteers(marks: Pick<Mark, 'userId' | 'outcome'>[]) {
  return new Set(marks.filter((m) => m.outcome === 'present').map((m) => m.userId)).size;
}

export function missingAttendance(sessions: OutreachOpportunity[], marks: Mark[], now: string) {
  const at = Date.parse(now);
  const unmarked = new Set(marks.filter((m) => !m.outcome).map((m) => m.eventId));
  return sessions
    .filter(
      (s) =>
        s.status === 'scheduled' &&
        Date.parse(s.startsAt) <= at &&
        (unmarked.has(s.id) || (!s.heldAt && !s.registeredCount)),
    )
    .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
}

export function programUrl(id?: number, tab: 'Schedule' | 'Attendance' = 'Schedule') {
  const params = new URLSearchParams({ tab: 'programs' });
  if (id) params.set('programId', String(id));
  if (tab === 'Attendance') params.set('detail', 'attendance');
  return `/outreach?${params}`;
}

import type { OutreachOpportunity, OutreachPerson } from './outreach';

export type Program = {
  id: number;
  name: string;
  description: string | null;
  type: 'school' | 'mentorship' | 'other';
  peopleReached: number | null;
  partnerName: string;
  firstProgram: 'FLL' | 'FTC' | null;
  teamNumber: string | null;
  leadUserId: string | null;
  allowSwaps: boolean;
  location: string;
  status: 'active' | 'paused' | 'archived';
};

export type Membership = {
  id: number;
  programId: number;
  userId: string;
  role: 'regular' | 'substitute';
  name: string;
  startsOn: string;
  endsOn: string;
  endedAt: string | null;
};

export type Mark = {
  eventId: number;
  userId: string;
  name: string;
  outcome: 'present' | 'absent' | 'excused' | null;
  creditedHours: number;
  source: string;
};

export type ProgramsView = {
  programs: Program[];
  students: OutreachPerson[];
  memberships: Membership[];
  season: { id: number; startsOn: string; endsOn: string } | null;
  marks: Mark[];
};

export function missingAttendance(sessions: OutreachOpportunity[], marks: Mark[], now: string) {
  const unmarked = new Set(marks.filter((m) => !m.outcome).map((m) => m.eventId));
  return sessions
    .filter(
      (s) =>
        s.status === 'scheduled' &&
        Date.parse(s.startsAt) <= Date.parse(now) &&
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

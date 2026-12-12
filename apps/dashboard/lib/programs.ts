import type { OutreachPerson } from './outreach';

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

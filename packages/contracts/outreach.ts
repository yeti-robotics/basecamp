import type { DateRange, EventInput, TeamEvent } from './events.js';
// Nest serializes Date fields as ISO strings on the wire.
export type OutreachOpportunity<Time = string> = Omit<
  TeamEvent<Time>,
  'hourCategory' | 'eventType' | 'managedOutreach'
> & {
  attendanceOutcome?: Mark['outcome'];
  programId?: number | null;
  programAllowsSwaps?: boolean | null;
  scheduleId?: number | null;
  isScheduleOverride?: boolean;
  heldAt?: Time | null;
  peopleReached?: number | null;
  impactNotes?: string | null;
  capacity: number;
  registrationClosesAt: Time;
  supervisorUserId: string | null;
  supervisor: string | null;
  registeredAt: Time | null;
  withdrawnAt: Time | null;
  registeredCount: number;
  creditedHours: number;
};

export type OutreachPerson = { id: string; name: string };
export type OutreachParticipant<Time = string> = {
  attendanceOutcome?: Mark['outcome'];
  userId: string;
  name: string;
  registeredAt: Time;
  withdrawnAt: Time | null;
  attendanceId: number | null;
  checkedInAt: Time | null;
  checkedOutAt: Time | null;
  creditedHours: number;
};

export type OutreachSwap = {
  id: number;
  eventId: number;
  direction: 'incoming' | 'outgoing';
  otherName: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';
};

export type OutreachView<Time = string> = {
  seasonId: number | null;
  canManage: boolean;
  canRegister: boolean;
  opportunities: OutreachOpportunity<Time>[];
  supervisors: OutreachPerson[];
  swaps: OutreachSwap[];
};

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

export type Membership<Time = string> = {
  id: number;
  programId: number;
  userId: string;
  role: 'regular' | 'substitute';
  name: string;
  startsOn: string;
  endsOn: string | null;
  endedAt: Time | null;
};

export type Mark = {
  eventId: number;
  userId: string;
  name: string;
  outcome: 'present' | 'absent' | 'excused' | null;
  creditedHours: number;
  source: string;
};

export type ProgramsView<Time = string> = {
  programs: Program[];
  students: OutreachPerson[];
  memberships: Membership<Time>[];
  season: (DateRange & { id: number }) | null;
  marks: Mark[];
};

export type RollParticipant<Time = string> = Pick<
  Mark,
  'userId' | 'name' | 'source' | 'outcome'
> & {
  note: string | null;
  attendanceId: number | null;
  checkedInAt: Time | null;
  checkedOutAt: Time | null;
};

export type Roll<Time = string> = {
  version: string;
  participants: RollParticipant<Time>[];
  eligible: OutreachPerson[];
  impactNotes: string | null;
  held: boolean;
  history: {
    userId: string;
    actorName: string | null;
    before: AttendanceSnapshot | null;
    after: AttendanceSnapshot | null;
    reason: string | null;
    createdAt: Time;
  }[];
};

export type AttendanceSnapshot = Pick<RollParticipant, 'outcome' | 'note'>;

export type OpportunityPanels<Time = string> = {
  participants: OutreachParticipant<Time>[];
  'eligible-participants': OutreachPerson[];
  'swap-candidates': OutreachPerson[];
  roll: Roll<Time>;
};

export type OpportunityInput = Omit<EventInput, 'eventType' | 'hourCategory' | 'seasonId'> & {
  capacity: number;
  registrationClosesAt: string;
  supervisorUserId?: string | null;
};

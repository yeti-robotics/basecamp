export type OutreachOpportunity = {
  attendanceOutcome?: 'present' | 'absent' | 'excused' | null;
  programId?: number | null;
  programAllowsSwaps?: boolean | null;
  scheduleId?: number | null;
  isScheduleOverride?: boolean;
  heldAt?: string | null;
  impactNotes?: string | null;
  id: number;
  seasonId: number;
  seasonName: string;
  name: string;
  description: string | null;
  location: string;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'cancelled';
  capacity: number;
  registrationClosesAt: string;
  supervisorUserId: string | null;
  supervisor: string | null;
  registeredAt: string | null;
  withdrawnAt: string | null;
  registeredCount: number;
  creditedHours: number;
};

export type OutreachPerson = { id: string; name: string };
export type OutreachParticipant = {
  attendanceOutcome?: 'present' | 'absent' | 'excused' | null;
  userId: string;
  name: string;
  registeredAt: string;
  withdrawnAt: string | null;
  attendanceId: number | null;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  creditedHours: number;
};

export type OutreachSwap = {
  id: number;
  eventId: number;
  direction: 'incoming' | 'outgoing';
  otherName: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';
};

export type OutreachView = {
  seasonId: number | null;
  canManage: boolean;
  canRegister: boolean;
  opportunities: OutreachOpportunity[];
  supervisors: OutreachPerson[];
  swaps: OutreachSwap[];
};

export function formatOutreachDate(iso: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/New_York',
  }).format(new Date(iso));
}

export async function outreachRequest<T>(path = '', options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/outreach${path}`, { ...options, cache: 'no-store' });
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    throw new Error(
      typeof result?.message === 'string' ? result.message : 'Outreach request failed. Try again.',
    );
  }
  return result as T;
}

export function outreachBody(method: string, data?: object): RequestInit {
  return data
    ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
    : { method };
}

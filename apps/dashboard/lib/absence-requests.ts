export type AbsenceDecision = 'approved' | 'declined';
export type AbsenceRequest = {
  id: number;
  eventName: string;
  startsAt: string;
  reason: string;
  decision: AbsenceDecision | null;
};

export type OwnAbsenceRequests = {
  canRequest: boolean;
  meetings: { id: number; name: string; startsAt: string }[];
  requests: AbsenceRequest[];
};

export type PendingAbsenceRequest = AbsenceRequest & {
  userId: string;
  name: string;
  preferredName: string | null;
};

export const attendanceDateTime = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/New_York',
});

export async function saveAbsence(path: string, method: 'POST' | 'PATCH', body: object) {
  try {
    const response = await fetch(`/api/attendance/absence-requests${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.ok) return null;
    const payload = await response.json();
    if (typeof payload?.message === 'string' && [400, 403, 404, 409].includes(response.status)) {
      return payload.message;
    }
  } catch {
    return 'Could not save the absence request. Try again.';
  }
  return 'Could not save the absence request. Try again.';
}

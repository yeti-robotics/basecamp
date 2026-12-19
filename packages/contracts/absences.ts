import type { AbsenceDecision } from './forms.js';

export type AbsenceRequest<Time = string> = {
  id: number;
  eventName: string;
  timeZone?: string | null;
  startsAt: Time;
  reason: string;
  decision: AbsenceDecision | null;
};

export type OwnAbsenceRequests<Time = string> = {
  canRequest: boolean;
  meetings: { id: number; name: string; timeZone?: string | null; startsAt: Time }[];
  requests: AbsenceRequest<Time>[];
};

export type PendingAbsenceRequest<Time = string> = AbsenceRequest<Time> & {
  userId: string;
  name: string;
  preferredName: string | null;
};

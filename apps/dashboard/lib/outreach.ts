import type { OutreachOpportunity, OutreachSwap } from '@repo/contracts/outreach';
import { dateFormatterByZone, TEAM_TIME_ZONE } from '@/lib/team-time-zone';

export type {
  OutreachOpportunity,
  OutreachParticipant,
  OutreachPerson,
  OutreachSwap,
  OutreachView,
} from '@repo/contracts/outreach';

const outreachDateByZone = dateFormatterByZone('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function formatOutreachDate(iso: string, timeZone = TEAM_TIME_ZONE) {
  return outreachDateByZone(timeZone).format(new Date(iso));
}

export async function outreachRequest<T>(path = '', options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/outreach${path}`, { ...options, cache: 'no-store' });
  const fallback = 'Outreach request failed. Try again.';
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(typeof error?.message === 'string' ? error.message : fallback);
  }
  const result = await response.json().catch(() => null);
  if (result === null) throw new Error(fallback);
  return result as T;
}

export function writeOutreach<T>(
  path: string,
  method: 'POST' | 'PUT' | 'PATCH' = 'POST',
  data?: object,
) {
  return outreachRequest<T>(
    path,
    data
      ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
      : { method },
  );
}

export function isRegistered(event: OutreachOpportunity) {
  return event.registeredAt !== null && event.withdrawnAt === null;
}

export function hasOpening(event: OutreachOpportunity, now: number) {
  return event.registeredCount < event.capacity && Date.parse(event.registrationClosesAt) > now;
}

export function chronologicalEvents(events: OutreachOpportunity[]) {
  return [...events].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

export function groupOpportunities(
  events: OutreachOpportunity[],
  swaps: OutreachSwap[],
  now: number,
) {
  const upcoming: OutreachOpportunity[] = [];
  const past: OutreachOpportunity[] = [];
  const upcomingIds = new Set<number>();
  for (const event of events) {
    if (event.status === 'scheduled' && Date.parse(event.startsAt) > now) {
      upcoming.push(event);
      upcomingIds.add(event.id);
    } else past.push(event);
  }
  const swapsByEvent = new Map<number, OutreachSwap[]>();
  for (const swap of swaps) {
    const group = swapsByEvent.get(swap.eventId);
    if (group) group.push(swap);
    else swapsByEvent.set(swap.eventId, [swap]);
  }
  return { upcoming, past: past.reverse(), upcomingIds, swapsByEvent };
}

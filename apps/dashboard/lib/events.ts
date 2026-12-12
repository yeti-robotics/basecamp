import { apiReadJson } from './api-server';

export interface TeamEvent {
  id: number;
  seasonId: number;
  seasonName: string;
  name: string;
  description: string | null;
  location: string;
  startsAt: string;
  endsAt: string;
  eventType: 'meeting' | 'extra_meeting' | 'outreach' | 'other';
  hourCategory: 'meeting' | 'outreach' | 'none';
  status: 'scheduled' | 'cancelled';
  managedOutreach?: boolean;
}

export async function getEvents(): Promise<TeamEvent[] | null> {
  const result = await apiReadJson<TeamEvent[]>('/api/events');
  if (result.kind === 'success') return result.data;
  if ('error' in result) console.error('Failed to load events:', result.error);
  return null;
}

import { apiFetch } from './api-server';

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
  try {
    const response = await apiFetch('/api/events');
    if (!response.ok) return null;
    return (await response.json()) as TeamEvent[];
  } catch (error) {
    console.error('Failed to load events:', error);
    return null;
  }
}

import type { TeamEvent } from '@repo/contracts/events';
import { apiFetch } from './api-server';

export type { TeamEvent } from '@repo/contracts/events';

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

import type { TeamEvent } from '@repo/contracts/events';
import { apiReadJson } from './api-server';

export type { TeamEvent } from '@repo/contracts/events';

export async function getEvents(): Promise<TeamEvent[] | null> {
  const result = await apiReadJson<TeamEvent[]>('/api/events');
  if (result.kind === 'success') return result.data;
  if ('error' in result) console.error('Failed to load events:', result.error);
  return null;
}

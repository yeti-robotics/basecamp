import type { SeasonView } from '@repo/contracts/seasons';
import { cache } from 'react';
import { apiFetch } from './api-server';

export type { Season, SeasonView } from '@repo/contracts/seasons';

type SeasonResult =
  | { status: 'ok'; view: SeasonView }
  | { status: 'unauthenticated' | 'forbidden' | 'unavailable' };

async function loadSeasons(): Promise<SeasonResult> {
  try {
    const response = await apiFetch(`/api/seasons`);
    if (response.status === 401) return { status: 'unauthenticated' };
    if (response.status === 403) return { status: 'forbidden' };
    if (!response.ok) throw new Error(`Season request failed (${response.status})`);
    return { status: 'ok', view: (await response.json()) as SeasonView };
  } catch (error) {
    console.error('Failed to load seasons:', error);
    return { status: 'unavailable' };
  }
}

export const getSeasons = cache(loadSeasons);

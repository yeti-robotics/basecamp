import 'server-only';
import { apiFetch } from './api-server';
import type { OutreachView } from './outreach';
import type { ProgramsView } from './programs';

export type OutreachResult<T> = { data: T } | { error: 'forbidden' | 'unavailable' };

async function load<T>(path: string): Promise<OutreachResult<T>> {
  try {
    const response = await apiFetch(path);
    if (response.status === 401 || response.status === 403) return { error: 'forbidden' };
    if (response.ok) {
      const data = await response.json();
      if (data !== null) return { data };
    }
  } catch {
    // Network failures and malformed responses both leave this section unavailable.
  }
  return { error: 'unavailable' };
}

export function getOutreach() {
  return load<OutreachView>('/api/outreach');
}

export function getPrograms() {
  return load<ProgramsView>('/api/outreach/programs');
}

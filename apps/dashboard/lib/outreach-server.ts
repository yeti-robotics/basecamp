import 'server-only';
import { apiFetch, apiReadJson } from './api-server';
import type { OutreachView } from './outreach';
import type { ProgramsView } from './programs';

export type OutreachResult<T> = { data: T } | { error: 'forbidden' | 'unavailable' };

export async function getPrograms(): Promise<OutreachResult<ProgramsView>> {
  try {
    const response = await apiFetch('/api/outreach/programs');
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

export async function getOutreach(): Promise<OutreachResult<OutreachView>> {
  const result = await apiReadJson<OutreachView | null>('/api/outreach');
  if (result.kind === 'http' && (result.status === 401 || result.status === 403)) {
    return { error: 'forbidden' };
  }
  if (result.kind === 'success' && result.data !== null) return { data: result.data };
  return { error: 'unavailable' };
}

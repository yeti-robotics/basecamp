import type { AdmissionSettings } from '@repo/contracts/admission';
import { apiFetch } from './api-server';
import { getSeasons } from './seasons';

type SettingsResult =
  | { status: 'ok'; settings: AdmissionSettings }
  | { status: 'forbidden' | 'unavailable' };

export async function getAdmissionSettings(): Promise<SettingsResult> {
  const access = await getSeasons();
  if (access.status === 'unavailable') return { status: 'unavailable' };
  if (access.status !== 'ok' || !access.view.canManage) return { status: 'forbidden' };

  try {
    const response = await apiFetch('/api/access/admission');
    if (response.status === 401 || response.status === 403) return { status: 'forbidden' };
    if (!response.ok) return { status: 'unavailable' };
    return { status: 'ok', settings: await response.json() };
  } catch {
    return { status: 'unavailable' };
  }
}

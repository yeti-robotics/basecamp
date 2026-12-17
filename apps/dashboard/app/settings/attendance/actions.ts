'use server';

import { revalidatePath } from 'next/cache';
import { apiFetch } from '@/lib/api-server';

import { getSession } from '@/lib/auth';
import { getSeasons } from '@/lib/seasons';

export async function saveDisplayPassword(password: string) {
  const session = await getSession();
  if (!session?.user) return false;
  const access = await getSeasons();
  if (access.status !== 'ok' || !access.view.canManage) return false;
  const response = await apiFetch('/api/settings/attendance/display-password', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (response.status !== 204) return false;
  revalidatePath('/settings/attendance');
  return true;
}

export async function saveCreditRules(
  rules: import('@repo/contracts/attendance').AttendanceCreditRules,
) {
  const session = await getSession();
  if (!session?.user) return false;
  const access = await getSeasons();
  if (access.status !== 'ok' || !access.view.canManage) return false;
  const response = await apiFetch('/api/settings/attendance/credit', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rules),
  });
  if (response.status !== 204) return false;
  revalidatePath('/settings/attendance');
  return true;
}

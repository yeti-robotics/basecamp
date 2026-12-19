'use server';

import type { AttendanceCreditRules } from '@repo/contracts/attendance';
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

type CreditFormState = { rules: AttendanceCreditRules; message: string };

export async function saveCreditRules(
  _previous: CreditFormState,
  data: FormData,
): Promise<CreditFormState> {
  const mode = data.get('mode');
  const rules = {
    staleMinutes: Number(data.get('threshold')),
    creditMinutes: Number(data.get('minutes')),
    meetingPercent: mode === 'percentage' ? Number(data.get('percent')) : null,
  };
  const failure = { rules, message: 'Could not save credit rules. Try again.' };
  if (mode !== 'fixed' && mode !== 'percentage') return failure;
  if (rules.creditMinutes > rules.staleMinutes)
    return { rules, message: 'Credit minutes cannot exceed the minimum elapsed minutes.' };
  try {
    const session = await getSession();
    if (!session?.user) return failure;
    const access = await getSeasons();
    if (access.status !== 'ok' || !access.view.canManage) return failure;
    const response = await apiFetch('/api/settings/attendance/credit', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rules),
    });
    if (response.status !== 204) return failure;
  } catch {
    return failure;
  }
  revalidatePath('/settings/attendance');
  return { rules, message: 'Credit rules saved.' };
}

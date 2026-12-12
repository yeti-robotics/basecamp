'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';

import { getSession } from '@/lib/auth';
import { getSeasons } from '@/lib/seasons';

export async function saveDisplayPassword(password: string) {
  const session = await getSession();
  if (!session?.user) return false;
  const access = await getSeasons();
  if (access.status !== 'ok' || !access.view.canManage) return false;
  const cookie = (await headers()).get('cookie');
  if (!cookie) return false;
  const api = process.env.API_INTERNAL_URL ?? 'http://localhost:8000';
  const response = await fetch(`${api}/api/settings/attendance/display-password`, {
    method: 'PUT',
    headers: { cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (response.status !== 204) return false;
  revalidatePath('/settings/attendance');
  return true;
}

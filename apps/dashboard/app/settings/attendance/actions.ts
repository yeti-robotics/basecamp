'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';

export async function saveDisplayPassword(password: string) {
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

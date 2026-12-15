'use server';
import { cookies } from 'next/headers';
import type { Mode } from '@/lib/branding';

export async function setMode(mode: Mode) {
  if (mode !== 'dark' && mode !== 'light') return;
  (await cookies()).set('basecamp-mode', mode, {
    path: '/',
    sameSite: 'lax',
    maxAge: 31536000,
    httpOnly: true,
  });
}

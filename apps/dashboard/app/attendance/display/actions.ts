'use server';

import { cookies } from 'next/headers';
import { authenticateDisplay, displayCookie } from '@/lib/display-auth';

export async function loginDisplay(password: string) {
  const session = await authenticateDisplay(password);
  if (typeof session === 'number') return session;
  (await cookies()).set(displayCookie, session.value, {
    httpOnly: true,
    secure: session.secure,
    sameSite: 'lax',
    path: '/',
    maxAge: session.maxAge,
    expires: session.expires,
  });
  return 204;
}

export async function logoutDisplay() {
  (await cookies()).delete(displayCookie);
}

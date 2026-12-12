'use server';

import { cookies } from 'next/headers';
import { authenticateDisplay } from '@/lib/display-auth';

const cookieName = 'attendance_display';

export async function loginDisplay(password: string) {
  const session = await authenticateDisplay(password);
  if (typeof session === 'number') return session;
  (await cookies()).set(cookieName, session.value, {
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
  (await cookies()).delete(cookieName);
}

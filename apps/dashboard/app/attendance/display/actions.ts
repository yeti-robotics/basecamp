'use server';

import { parseSetCookie } from 'cookie';
import { cookies, headers } from 'next/headers';

const cookieName = 'attendance_display';

export async function loginDisplay(password: string) {
  const api = process.env.API_INTERNAL_URL ?? 'http://localhost:8000';
  const forwardedFor = (await headers()).get('x-forwarded-for');
  const response = await fetch(`${api}/api/attendance-display/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(forwardedFor && { 'X-Forwarded-For': forwardedFor }),
    },
    body: JSON.stringify({ password }),
  });
  if (response.status !== 204) return response.status;
  const session = response.headers
    .getSetCookie()
    .map((value) => parseSetCookie(value))
    .find((cookie) => cookie.name === cookieName);
  if (!session?.value) throw new Error('Missing display session');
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

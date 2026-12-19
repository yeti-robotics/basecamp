import 'server-only';
import { parseSetCookie } from 'cookie';
import { cookies, headers } from 'next/headers';

// A display session is independent of dashboard sign-in. Never forward member cookies.
const displayApi = `${process.env.API_INTERNAL_URL ?? 'http://localhost:8000'}/api/attendance-display`;
export const displayCookie = 'attendance_display';

export async function getDisplaySession(): Promise<'authenticated' | 'locked' | 'unavailable'> {
  const token = (await cookies()).get(displayCookie)?.value;
  if (!token) return 'locked';

  try {
    const response = await fetch(`${displayApi}/session`, {
      headers: { cookie: `${displayCookie}=${encodeURIComponent(token)}` },
      cache: 'no-store',
    });
    if (response.status === 401) return 'locked';
    return response.ok ? 'authenticated' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

// Facility monitors authenticate with the shared password through the rate-limited API.
export async function authenticateDisplay(password: string) {
  if (typeof password !== 'string' || !password.trim() || Array.from(password).length > 128)
    return 401;
  const forwardedFor = (await headers()).get('x-forwarded-for');
  const response = await fetch(`${displayApi}/login`, {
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
    .find((cookie) => cookie.name === displayCookie);
  if (!session?.value) throw new Error('Missing display session');
  return { ...session, value: session.value };
}

import { parseSetCookie } from 'cookie';
import { headers } from 'next/headers';

// Facility monitors authenticate with the shared password through the rate-limited API.
export async function authenticateDisplay(password: string) {
  if (typeof password !== 'string' || !password.trim() || Array.from(password).length > 128)
    return 401;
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
    .find((cookie) => cookie.name === 'attendance_display');
  if (!session?.value) throw new Error('Missing display session');
  return { ...session, value: session.value };
}

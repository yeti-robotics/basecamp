import 'server-only';
import { headers } from 'next/headers';

/** Forward only the current request's cookies to the internal Basecamp API. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const cookie = (await headers()).get('cookie');
  if (!cookie) return new Response(null, { status: 401 });
  return fetchWithCookie(path, cookie, init);
}

// Session retries reuse the original cookie and AbortSignal.
export function fetchWithCookie(path: string, cookie: string, init: RequestInit) {
  if (!path.startsWith('/api/')) throw new Error('Expected a Basecamp API path');
  const requestHeaders = new Headers(init.headers);
  requestHeaders.set('cookie', cookie);
  const origin = process.env.API_INTERNAL_URL ?? 'http://localhost:8000';
  return fetch(origin + path, { ...init, headers: requestHeaders, cache: 'no-store' });
}

/** For optional sections where denial and an outage both render as unavailable. */
export async function readOptional<T>(path: string): Promise<T | null> {
  try {
    const response = await apiFetch(path);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

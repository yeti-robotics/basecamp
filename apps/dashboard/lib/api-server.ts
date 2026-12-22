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

type ApiJsonResult<T> =
  | { kind: 'success'; status: number; data: T }
  | { kind: 'http'; status: number }
  | { kind: 'network'; error: unknown }
  | { kind: 'decode'; status: number; error: unknown };

export async function apiReadJson<T>(path: string): Promise<ApiJsonResult<T>> {
  let response: Response;
  try {
    response = await apiFetch(path);
  } catch (error) {
    return { kind: 'network', error };
  }
  if (!response.ok) return { kind: 'http', status: response.status };

  try {
    return { kind: 'success', status: response.status, data: (await response.json()) as T };
  } catch (error) {
    return { kind: 'decode', status: response.status, error };
  }
}

/** For optional sections where denial and an outage both render as unavailable. */
export async function readOptional<T>(path: string): Promise<T | null> {
  const result = await apiReadJson<T>(path);
  return result.kind === 'success' ? result.data : null;
}

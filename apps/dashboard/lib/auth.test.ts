import { afterEach, beforeEach, expect, it, type Mock, vi } from 'vitest';
import { getSession } from './auth';

vi.mock('next/headers', () => ({ headers: vi.fn() }));

import { headers } from 'next/headers';

const session = {
  user: { id: 'user-1', name: 'Ada', email: 'ada@example.com' },
  session: { id: 'session-1', expiresAt: '2026-12-01T00:00:00.000Z' },
};

function mockCookie(cookie?: string) {
  (headers as Mock).mockResolvedValue(new Headers(cookie ? { cookie } : undefined));
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

beforeEach(() => {
  vi.useRealTimers();
  mockCookie('better-auth.session_token=valid');
});

afterEach(() => {
  vi.useRealTimers();
});

it('returns null without calling the API when the browser has no session cookie', async () => {
  mockCookie();
  global.fetch = vi.fn();

  await expect(getSession()).resolves.toBeNull();
  expect(global.fetch).not.toHaveBeenCalled();
});

it('returns null when the API confirms there is no session', async () => {
  global.fetch = vi.fn().mockResolvedValue(jsonResponse(null));

  await expect(getSession()).resolves.toBeNull();
});

it('returns the session when the API is up', async () => {
  global.fetch = vi.fn().mockResolvedValue(jsonResponse(session));

  await expect(getSession()).resolves.toEqual(session);
  expect(global.fetch).toHaveBeenCalledWith(
    'http://localhost:8000/api/auth/get-session',
    expect.objectContaining({
      headers: new Headers({ cookie: 'better-auth.session_token=valid' }),
      cache: 'no-store',
    }),
  );
});

it('forwards the proxy chain on every attempt without accepting a caller-provided client identity', async () => {
  vi.useFakeTimers();
  (headers as Mock).mockResolvedValue(
    new Headers({
      cookie: 'session=one',
      'x-forwarded-for': '192.0.2.5, 10.0.0.9',
      'x-basecamp-client-ip': '192.0.2.99',
    }),
  );
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(null, 503))
    .mockResolvedValue(jsonResponse({ ...session, needsRefresh: true }));
  global.fetch = fetcher;
  const pending = getSession();
  await vi.advanceTimersByTimeAsync(200);
  await expect(pending).resolves.toMatchObject({ needsRefresh: true });
  expect(fetcher).toHaveBeenCalledTimes(2);
  for (const [, init] of fetcher.mock.calls) {
    expect(init.headers.get('x-forwarded-for')).toBe('192.0.2.5, 10.0.0.9');
    expect(init.headers.has('x-basecamp-client-ip')).toBe(false);
  }
});

it('waits through an API restart and then returns the existing session', async () => {
  vi.useFakeTimers();
  global.fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('fetch failed'))
    .mockResolvedValueOnce(jsonResponse(session));

  const pending = getSession();
  await vi.advanceTimersByTimeAsync(200);

  await expect(pending).resolves.toEqual(session);
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

it('retries a restart status and does not report the member as signed out', async () => {
  vi.useFakeTimers();
  global.fetch = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ message: 'starting' }, 503))
    .mockResolvedValueOnce(jsonResponse(session));

  const pending = getSession();
  await vi.advanceTimersByTimeAsync(200);

  await expect(pending).resolves.toEqual(session);
});

it('reports a definitive API rejection without waiting for a restart', async () => {
  global.fetch = vi.fn().mockResolvedValue(jsonResponse({ message: 'nope' }, 401));

  await expect(getSession()).rejects.toThrow('Session check failed (401)');
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

it('fails the page instead of sending a still-valid session to sign-in', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  global.fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));

  const pending = getSession();
  const assertion = expect(pending).rejects.toThrow(/session check failed/i);
  await vi.advanceTimersByTimeAsync(10_000);

  await assertion;
});

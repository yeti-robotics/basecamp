import { headers } from 'next/headers';
import { afterEach, expect, it, vi } from 'vitest';
import { apiFetch, apiReadJson } from './api-server';

vi.mock('next/headers', () => ({ headers: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

it('keeps request cookies isolated and forces uncached internal requests', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({}));
  vi.stubGlobal('fetch', request);
  vi.mocked(headers)
    .mockResolvedValueOnce(new Headers({ cookie: 'session=one', 'x-private': 'ignored' }))
    .mockResolvedValueOnce(new Headers({ cookie: 'session=two' }));
  const init = {
    headers: { cookie: 'ignored', accept: 'application/json' },
    cache: 'force-cache',
  } as const;
  await apiFetch('/api/events', init);
  await apiFetch('/api/events', init);
  for (const [index, cookie] of ['session=one', 'session=two'].entries()) {
    expect(request).toHaveBeenNthCalledWith(index + 1, 'http://localhost:8000/api/events', {
      headers: new Headers({ cookie, accept: 'application/json' }),
      cache: 'no-store',
    });
  }
  expect(init.headers.cookie).toBe('ignored');
});

it('does not send an anonymous read or forward cookies to an external URL', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  vi.mocked(headers)
    .mockResolvedValueOnce(new Headers())
    .mockResolvedValueOnce(new Headers({ cookie: 'session=test' }));
  expect((await apiFetch('/api/events')).status).toBe(401);
  await expect(apiFetch('https://example.test/api/events')).rejects.toThrow(
    'Expected a Basecamp API path',
  );
  expect(request).not.toHaveBeenCalled();
});

it('distinguishes JSON responses, HTTP errors, network failures, and malformed bodies', async () => {
  vi.mocked(headers).mockResolvedValue(new Headers({ cookie: 'session=test' }));
  const networkError = new TypeError('fetch failed');
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ value: 1 }, { status: 201 }))
      .mockResolvedValueOnce(new Response('{', { status: 503 }))
      .mockRejectedValueOnce(networkError)
      .mockResolvedValueOnce(new Response('{', { status: 200 })),
  );

  const read = () => apiReadJson('/api/events');
  await expect(read()).resolves.toEqual({ kind: 'success', status: 201, data: { value: 1 } });
  await expect(read()).resolves.toEqual({ kind: 'http', status: 503 });
  await expect(read()).resolves.toEqual({ kind: 'network', error: networkError });
  await expect(read()).resolves.toMatchObject({
    kind: 'decode',
    status: 200,
    error: expect.any(SyntaxError),
  });
});

it('reports missing cookies as HTTP 401 without fetching', async () => {
  vi.mocked(headers).mockResolvedValue(new Headers());
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  await expect(apiReadJson('/api/events')).resolves.toEqual({ kind: 'http', status: 401 });
  expect(request).not.toHaveBeenCalled();
});

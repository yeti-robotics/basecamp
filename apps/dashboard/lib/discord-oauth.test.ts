import { afterEach, expect, it, vi } from 'vitest';
import { getDiscordOAuthSettings } from './discord-oauth';

vi.mock('next/headers', () => ({ headers: async () => new Headers({ cookie: 'session=admin' }) }));
afterEach(() => {
  vi.unstubAllGlobals();
});

const status = {
  clientId: '100000000000000001',
  pendingClientId: '100000000000000002',
  loadedClientId: '100000000000000001',
  pendingLoaded: false,
  activeLoaded: true,
};

it('sends only public OAuth rotation status to the browser', async () => {
  const request = vi
    .fn()
    .mockResolvedValue(
      Response.json({ ...status, clientSecret: 'private', pendingSecret: 'secret' }),
    );
  vi.stubGlobal('fetch', request);
  expect(await getDiscordOAuthSettings()).toEqual(status);
  expect(request).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/access\/admission\/oauth$/),
    expect.objectContaining({ cache: 'no-store' }),
  );
});

it('does not open staging for malformed rotation state', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ ...status, pendingLoaded: 'false' })),
  );
  expect(await getDiscordOAuthSettings()).toBeNull();
});

import { expect, it, type Mock, vi } from 'vitest';
import { getBotStatus } from '../../../lib/bot-settings';

vi.mock('next/headers', () => ({ headers: vi.fn() }));

import { headers } from 'next/headers';

it('forwards the session cookie without caching and never returns token data', async () => {
  (headers as Mock).mockResolvedValue(new Headers({ cookie: 'session=portal-session' }));
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      desiredEnabled: false,
      tokenConfigured: true,
      connection: 'off',
      statusMessage: 'YETI ARE YOU READY?',
      message: 'must-not-reach-the-page',
      token: 'must-not-reach-the-page',
      tokenCiphertext: 'must-not-reach-the-page-either',
    }),
  }) as Mock;
  const result = await getBotStatus();
  expect((global.fetch as Mock).mock.calls[0]?.[1].headers.get('cookie')).toBe(
    'session=portal-session',
  );
  expect(result).toEqual({
    desiredEnabled: false,
    tokenConfigured: true,
    connection: 'off',
    statusMessage: 'YETI ARE YOU READY?',
  });
  expect(JSON.stringify(result)).not.toContain('must-not-reach-the-page');
  expect(global.fetch).toHaveBeenCalledWith(
    'http://localhost:8000/api/settings/bot',
    expect.objectContaining({ headers: expect.any(Headers), cache: 'no-store' }),
  );
});

it('returns no status for a forbidden actor', async () => {
  (headers as Mock).mockResolvedValue(new Headers({ cookie: 'session=member' }));
  global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 403 }) as Mock;
  await expect(getBotStatus()).resolves.toBeNull();
});

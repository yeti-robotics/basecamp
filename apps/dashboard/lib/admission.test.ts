import { afterEach, expect, it, vi } from 'vitest';
import { getAdmissionSettings } from './admission';

vi.mock('next/headers', () => ({ headers: async () => new Headers({ cookie: 'session=member' }) }));
afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  [Response.json({ canManage: false }), 'forbidden'],
  [new Response(null, { status: 503 }), 'unavailable'],
])(
  'avoids requesting pending invitations without confirmed access (%s)',
  async (access, status) => {
    const request = vi.fn().mockResolvedValueOnce(access);
    vi.stubGlobal('fetch', request);
    expect(await getAdmissionSettings()).toEqual({ status });
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/seasons$/),
      expect.anything(),
    );
  },
);

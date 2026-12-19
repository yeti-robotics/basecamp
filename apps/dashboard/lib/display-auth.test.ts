import { afterEach, expect, it, vi } from 'vitest';
import { getDisplaySession } from './display-auth';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  get.mockReset();
});

it('avoids session requests without a display cookie', async () => {
  vi.stubGlobal('fetch', vi.fn());
  expect(await getDisplaySession()).toBe('locked');
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  [200, 'authenticated'],
  [401, 'locked'],
  [503, 'unavailable'],
] as const)('checks only the display cookie for status %i', async (status, expected) => {
  get.mockReturnValue({ value: 'test session' });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })));
  expect(await getDisplaySession()).toBe(expected);
  expect(get).toHaveBeenCalledWith('attendance_display');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/attendance-display\/session$/), {
    headers: { cookie: 'attendance_display=test%20session' },
    cache: 'no-store',
  });
});

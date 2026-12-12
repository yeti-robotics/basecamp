import { beforeEach, expect, it, type Mock, vi } from 'vitest';
import { getAttendanceOverview } from '../lib/attendance';
import { getSession } from '../lib/auth';
import { getMemberProfile } from '../lib/roster';
import HomePage from './page';

vi.mock('../lib/attendance', () => ({ getAttendanceOverview: vi.fn() }));
vi.mock('../lib/auth', () => ({ getSession: vi.fn() }));
vi.mock('../lib/roster', () => ({ getMemberProfile: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

import { redirect } from 'next/navigation';

const session = {
  user: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' },
  session: { id: 'session-1', expiresAt: '2026-12-01T00:00:00.000Z' },
};

beforeEach(() => {
  vi.clearAllMocks();
  (getSession as Mock).mockResolvedValue(session);
  (getMemberProfile as Mock).mockResolvedValue({
    name: 'Ada Lovelace',
    preferredName: 'Sam Rivers',
  });
  (getAttendanceOverview as Mock).mockResolvedValue(null);
});

it('sends signed-out visitors to sign in', async () => {
  (getSession as Mock).mockResolvedValue(null);

  await expect(HomePage()).rejects.toThrow('NEXT_REDIRECT:/auth');
  expect(getMemberProfile).not.toHaveBeenCalled();
  expect(getAttendanceOverview).not.toHaveBeenCalled();
});

it('sends members without a preferred name to onboarding', async () => {
  (getMemberProfile as Mock).mockResolvedValue({ name: 'Ada Lovelace', preferredName: null });

  await expect(HomePage()).rejects.toThrow('NEXT_REDIRECT:/onboarding');
  expect(redirect).toHaveBeenCalledWith('/onboarding');
  expect(getAttendanceOverview).not.toHaveBeenCalled();
});

it('does not open the dashboard when the profile API fails', async () => {
  (getMemberProfile as Mock).mockRejectedValue(new Error('Could not load member profile (503)'));

  await expect(HomePage()).rejects.toThrow('Could not load member profile (503)');
  expect(redirect).not.toHaveBeenCalled();
  expect(getAttendanceOverview).not.toHaveBeenCalled();
});

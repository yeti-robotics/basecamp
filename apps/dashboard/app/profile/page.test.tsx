import { screen } from '@testing-library/react';
import { beforeEach, expect, it, type Mock, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { getSession } from '../../lib/auth';
import { getMemberProfile } from '../../lib/roster';
import ProfilePage from './page';

vi.mock('../../lib/auth', () => ({ getSession: vi.fn() }));
vi.mock('../../lib/roster', () => ({ getMemberProfile: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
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
    preferredName: null,
  });
});

it('sends signed-out visitors to sign in', async () => {
  (getSession as Mock).mockResolvedValue(null);

  await expect(ProfilePage()).rejects.toThrow('NEXT_REDIRECT:/auth');
  expect(redirect).toHaveBeenCalledWith('/auth');
  expect(getMemberProfile).not.toHaveBeenCalled();
});

it.each([null, { preferredName: null }, { preferredName: 'Sam' }])(
  'routes incomplete profiles to standalone setup',
  async (profile) => {
    (getMemberProfile as Mock).mockResolvedValue(profile);
    await expect(ProfilePage()).rejects.toThrow('NEXT_REDIRECT:/onboarding');
  },
);

it('shows the saved name for editing', async () => {
  (getMemberProfile as Mock).mockResolvedValue({
    name: 'Ada Lovelace',
    preferredName: 'Sam Rivers',
  });

  renderDashboard(await ProfilePage());

  expect(screen.getByRole('textbox', { name: 'First name' })).toHaveValue('Sam');
  expect(screen.getByLabelText('Last name')).toHaveValue('Rivers');
  expect(screen.getByRole('heading', { name: 'Profile' })).toBeVisible();
});

it('does not render the form when the profile API fails', async () => {
  (getMemberProfile as Mock).mockRejectedValue(new Error('Could not load member profile (503)'));

  await expect(ProfilePage()).rejects.toThrow('Could not load member profile (503)');
  expect(redirect).not.toHaveBeenCalled();
});

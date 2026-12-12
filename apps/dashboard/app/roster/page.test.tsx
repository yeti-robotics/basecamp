import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, type Mock, vi } from 'vitest';
import { getSession } from '../../lib/auth';
import { getMemberProfile, getRosterView } from '../../lib/roster';
import RosterPage from './page';

vi.mock('../../lib/auth', () => ({ getSession: vi.fn() }));
vi.mock('../../lib/roster', () => ({
  getMemberProfile: vi.fn(),
  getRosterView: vi.fn(),
}));
vi.mock('./RosterTable', () => ({
  RosterTable: () => <h1>Roster</h1>,
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

import { redirect } from 'next/navigation';

const session = {
  user: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com', image: null },
  session: { id: 'session-1', expiresAt: '2026-12-01T00:00:00.000Z' },
};

beforeEach(() => {
  vi.clearAllMocks();
  (getSession as Mock).mockResolvedValue(session);
  (getMemberProfile as Mock).mockResolvedValue({
    name: 'Ada Lovelace',
    preferredName: 'Sam Rivers',
  });
  (getRosterView as Mock).mockResolvedValue({
    season: { id: 1, name: '2026–27', startsOn: '2026-05-15', endsOn: '2027-05-14' },
    members: [],
    canManage: false,
    seasons: [],
    ownMember: {
      id: 5,
      userId: 'user-1',
      name: '',
      image: null,
      role: 'student',
      studentExperience: 'rookie',
      state: 'active',
    },
  });
});

it('sends members without a preferred name to onboarding before loading the roster', async () => {
  (getMemberProfile as Mock).mockResolvedValue({ name: 'Ada Lovelace', preferredName: null });

  await expect(RosterPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
    'NEXT_REDIRECT:/onboarding',
  );
  expect(redirect).toHaveBeenCalledWith('/onboarding');
  expect(getRosterView).not.toHaveBeenCalled();
});

it('uses the roster response and does not request the profile again', async () => {
  render(await RosterPage({ searchParams: Promise.resolve({}) }));

  expect(screen.getByRole('heading', { name: 'Roster' })).toBeInTheDocument();
  expect(getMemberProfile).toHaveBeenCalledTimes(1);
});

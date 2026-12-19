import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, type Mock, vi } from 'vitest';
import { getSession } from '../../lib/auth';
import { getMemberProfile, getRosterView } from '../../lib/roster';
import RosterPage from './page';
import { RosterTable } from './RosterTable';

vi.mock('../../lib/auth', () => ({ getSession: vi.fn() }));
vi.mock('../../lib/roster', () => ({
  getMemberProfile: vi.fn(),
  getRosterView: vi.fn(),
}));
vi.mock('./RosterTable', () => ({
  RosterTable: vi.fn(() => <h1>Roster</h1>),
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

it('loads the selected season and supplies the signed-in viewer to the roster', async () => {
  render(await RosterPage({ searchParams: Promise.resolve({ seasonId: '3' }) }));

  expect(screen.getByRole('heading', { name: 'Roster' })).toBeInTheDocument();
  expect(getRosterView).toHaveBeenCalledExactlyOnceWith(3);
  expect(vi.mocked(RosterTable).mock.calls[0]?.[0]).toMatchObject({
    viewerId: session.user.id,
    impersonatorId: undefined,
    canManage: false,
    ownMember: { userId: session.user.id, name: session.user.name },
  });
  expect(getMemberProfile).toHaveBeenCalledTimes(1);
});

it('does not offer current roster edits when the requested past season failed to load', async () => {
  (getRosterView as Mock).mockResolvedValue({
    canManage: true,
    season: { id: 4, name: 'Current season' },
    members: [],
    ownMember: null,
  });

  render(await RosterPage({ searchParams: Promise.resolve({ seasonId: '3' }) }));

  expect(RosterTable).not.toHaveBeenCalled();
  expect(screen.getByText("That season's roster could not be loaded")).toBeInTheDocument();
  const form = screen.getByRole('button', { name: 'Reload roster' }).closest('form')!;
  expect(form).toHaveAttribute('action', '/roster');
  expect(new FormData(form).get('seasonId')).toBe('3');
  expect(screen.getByRole('link', { name: 'Current season' })).toHaveAttribute('href', '/roster');
});

it('explains a failed past season without offering current roster edits', async () => {
  (getRosterView as Mock).mockResolvedValue(null);

  render(await RosterPage({ searchParams: Promise.resolve({ seasonId: '3' }) }));

  expect(RosterTable).not.toHaveBeenCalled();
  expect(screen.getByText("That season's roster could not be loaded")).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Current season' })).toHaveAttribute('href', '/roster');
  expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
});

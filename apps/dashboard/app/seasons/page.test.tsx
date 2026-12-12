import { screen } from '@testing-library/react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { getSession } from '../../lib/auth';
import { getMemberProfile } from '../../lib/roster';
import SeasonsPage from './page';

vi.mock('next/headers', () => ({ headers: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('../../lib/auth', () => ({ getSession: vi.fn() }));
vi.mock('../../lib/roster', () => ({ getMemberProfile: vi.fn() }));

const originalFetch = globalThis.fetch;
const fetchApi = vi.fn();

beforeEach(() => {
  globalThis.fetch = fetchApi;
  fetchApi.mockReset();
  vi.mocked(redirect).mockClear();
  vi.mocked(headers).mockResolvedValue(new Headers({ cookie: 'session=member' }));
  vi.mocked(getSession).mockResolvedValue({
    user: { id: 'member', name: 'Team Member', email: 'member@example.com' },
    session: { id: 'session', expiresAt: '2027-01-01' },
  });
  vi.mocked(getMemberProfile).mockResolvedValue({
    name: 'Team Member',
    preferredName: 'Team Member',
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

it('sends the member to sign-in when seasons returns 401', async () => {
  fetchApi.mockResolvedValue({ status: 401, ok: false });

  await expect(SeasonsPage()).rejects.toThrow('NEXT_REDIRECT');
  expect(redirect).toHaveBeenCalledWith('/auth');
});

it('sends the member to sign-in when the season request has no cookie', async () => {
  vi.mocked(headers).mockResolvedValue(new Headers());

  await expect(SeasonsPage()).rejects.toThrow('NEXT_REDIRECT');
  expect(redirect).toHaveBeenCalledWith('/auth');
  expect(fetchApi).not.toHaveBeenCalled();
});

it('explains the role requirement when seasons returns 403', async () => {
  fetchApi.mockResolvedValue({ status: 403, ok: false });

  renderDashboard(await SeasonsPage());

  expect(
    screen.getByText('Season management is available to Team Admins and Mentors.'),
  ).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
});

it.each([503, 'network rejection'])('offers a fresh request after %s', async (failure) => {
  if (failure === 503) fetchApi.mockResolvedValue({ status: 503, ok: false });
  else fetchApi.mockRejectedValue(new TypeError('fetch failed'));

  renderDashboard(await SeasonsPage());

  expect(screen.getByRole('alert')).toHaveTextContent('Seasons could not be loaded');
  expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/seasons');
  expect(
    screen.queryByText('Season management is available to Team Admins and Mentors.'),
  ).not.toBeInTheDocument();
});

it('shows the setup form when the first-admin season response permits bootstrap', async () => {
  fetchApi.mockResolvedValue({
    status: 200,
    ok: true,
    json: async () => ({
      seasons: [],
      currentSeasonId: null,
      canView: true,
      canManage: false,
      canManageAttendance: false,
      canBootstrap: true,
      suggestedDates: { startsOn: '2027-05-15', endsOn: '2028-05-14' },
    }),
  });

  renderDashboard(await SeasonsPage());

  expect(screen.getByText('No season is active today.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Create season' })).toBeVisible();
});

it('keeps season editing available without inventing targets when requirements cannot load', async () => {
  fetchApi
    .mockResolvedValueOnce(
      Response.json({
        seasons: [{ id: 1, name: '2026–27', startsOn: '2026-05-15', endsOn: '2027-05-14' }],
        currentSeasonId: 1,
        canManage: true,
        canBootstrap: false,
        suggestedDates: { startsOn: '2027-05-15', endsOn: '2028-05-14' },
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }));

  renderDashboard(await SeasonsPage());

  expect(screen.getByRole('button', { name: 'Edit 2026–27' })).toBeVisible();
  expect(screen.getByText('Competition requirements could not be loaded.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save requirements' })).not.toBeInTheDocument();
});

import { render, screen, within } from '@testing-library/react';
import { headers } from 'next/headers';
import type { ReactElement, ReactNode } from 'react';
import { getSession } from '../lib/auth';
import RootLayout from './layout';

jest.mock('../lib/auth-client', () => ({ switchAuthUser: jest.fn() }));
jest.mock('next/headers', () => ({ headers: jest.fn() }));
jest.mock('next/navigation', () => ({ usePathname: () => '/' }));
jest.mock('../lib/auth', () => ({ getSession: jest.fn() }));
jest.mock('./SignOutButton', () => ({
  SignOutButton: () => <button type="button">Sign out</button>,
}));

const user = { id: 'member', name: 'Team Member', email: 'member@example.com' };
const originalFetch = globalThis.fetch;
const fetchApi = jest.fn();
const baseLinks = ['Overview', 'Events', 'Outreach'];
const mentorLinks = [...baseLinks, 'Attendance', 'Roster', 'Seasons'];

beforeEach(() => {
  globalThis.fetch = fetchApi;
  fetchApi.mockReset();
  jest.mocked(headers).mockResolvedValue(new Headers({ cookie: 'session=member' }));
  jest.mocked(getSession).mockResolvedValue({
    user,
    session: { id: 'session', expiresAt: '2027-01-01' },
  });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

it.each([
  {
    role: 'student',
    membership: { role: 'student', state: 'active' },
    access: null,
    links: [...baseLinks, 'Roster'],
  },
  {
    role: 'student leader',
    membership: { role: 'student_leader', state: 'active' },
    access: null,
    links: [...baseLinks, 'Roster'],
  },
  {
    role: 'mentor',
    access: { canView: true, canManageAttendance: true, canManage: false },
    links: mentorLinks,
  },
  {
    role: 'team admin',
    access: { canView: true, canManageAttendance: true, canManage: true },
    links: [...mentorLinks, 'Discord bot'],
  },
  {
    role: 'member without a season assignment',
    membership: null,
    access: null,
    links: baseLinks,
  },
  {
    role: 'removed mentor with access to their own membership record',
    membership: { role: 'mentor', state: 'removed' },
    access: null,
    links: [...baseLinks, 'Roster'],
  },
  {
    role: 'first-admin bootstrap user',
    access: { canView: true, canManageAttendance: false, canManage: false, canBootstrap: true },
    links: [...baseLinks, 'Roster', 'Seasons'],
  },
  {
    role: 'member with their own roster record during a season outage',
    membership: { role: 'mentor', state: 'active' },
    failureStatus: 503,
    links: [...baseLinks, 'Roster'],
  },
  {
    role: 'member whose season request was unauthenticated',
    membership: null,
    failureStatus: 401,
    links: baseLinks,
  },
])('shows only the authorized links for a $role', async (scenario) => {
  const { membership, access, failureStatus, links } = scenario;
  fetchApi.mockImplementation((url: string) => {
    switch (new URL(url).pathname) {
      case '/api/seasons':
        return access
          ? { ok: true, json: async () => access }
          : { ok: false, status: failureStatus ?? 403 };
      case '/api/roster/me':
        return { ok: true, json: async () => membership };
      default:
        throw new Error(`Unexpected API request: ${url}`);
    }
  });

  const layout: ReactElement<{ children: ReactElement<{ children: ReactNode }> }> =
    await RootLayout({
      children: null,
    });
  render(layout.props.children.props.children);

  const nav = within(screen.getByRole('navigation', { name: 'Dashboard' }));
  expect(nav.getAllByRole('link').map((link) => link.textContent)).toEqual(links);
  const expectedCategories = ['Member'];
  if (links.includes('Attendance') || links.includes('Seasons') || links.includes('Roster')) {
    expectedCategories.push('Team');
  }
  if (links.includes('Discord bot')) expectedCategories.push('Administration');
  expect(nav.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual(
    expectedCategories,
  );
  expect(nav.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  expect(
    within(screen.getByRole('navigation', { name: 'Account' })).getByRole('link', {
      name: 'Profile',
    }),
  ).toHaveAttribute('href', '/profile');
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

import { render, screen, within } from '@testing-library/react';
import { headers } from 'next/headers';
import type { ReactElement, ReactNode } from 'react';
import { getSession } from '../lib/auth';
import RootLayout from './layout';

jest.mock('next/headers', () => ({ headers: jest.fn() }));
jest.mock('next/navigation', () => ({ usePathname: () => '/' }));
jest.mock('../lib/auth', () => ({ getSession: jest.fn() }));
jest.mock('./SignOutButton', () => ({
  SignOutButton: () => <button type="button">Sign out</button>,
}));

const user = { id: 'member', name: 'Team Member', email: 'member@example.com' };
const originalFetch = globalThis.fetch;
const fetchApi = jest.fn();
const baseLinks = ['Overview', 'Events', 'Outreach', 'Procurement'];
const mentorLinks = [...baseLinks, 'Attendance', 'Seasons', 'Roster'];

beforeEach(() => {
  globalThis.fetch = fetchApi;
  fetchApi.mockReset();
  jest.mocked(headers).mockResolvedValue(new Headers({ cookie: 'session=member' }));
  jest.mocked(getSession).mockResolvedValue({
    user,
    session: { id: 'session', expiresAt: '2027-01-01' },
  });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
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
    links: [...mentorLinks, 'Settings'],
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
    links: [...baseLinks, 'Seasons', 'Roster'],
  },
])('shows only the authorized links for a $role', async ({ membership, access, links }) => {
  fetchApi.mockImplementation((url: string) => {
    switch (new URL(url).pathname) {
      case '/api/seasons':
        return access ? { ok: true, json: async () => access } : { ok: false, status: 403 };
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
  expect(nav.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

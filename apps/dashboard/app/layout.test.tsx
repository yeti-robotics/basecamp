import { render, screen, within } from '@testing-library/react';
import { headers } from 'next/headers';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getSession } from '../lib/auth';
import RootLayout from './layout';

vi.mock('../lib/auth-client', () => ({ switchAuthUser: vi.fn() }));
vi.mock('next/font/local', () => ({
  default: ({ variable }: { variable: string }) => ({ variable }),
}));
vi.mock('next/headers', () => ({ headers: vi.fn(), cookies: async () => new Map() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('../lib/auth', () => ({ getSession: vi.fn() }));
vi.mock('./SignOutButton', () => ({
  SignOutButton: () => <button type="button">Sign out of Basecamp</button>,
}));

const user = { id: 'member', name: 'Team Member', email: 'member@example.com' };
const originalFetch = globalThis.fetch;
const fetchApi = vi.fn();
const baseLinks = ['Overview', 'My attendance', 'Calendar', 'Outreach', 'Procurement'];
const mentorLinks = [...baseLinks, 'Attendance', 'Roster', 'Seasons', 'Member progress'];

beforeEach(() => {
  globalThis.fetch = fetchApi;
  fetchApi.mockReset();
  vi.mocked(headers).mockResolvedValue(new Headers({ cookie: 'session=member' }));
  vi.mocked(getSession).mockResolvedValue({
    user,
    session: { id: 'session', expiresAt: '2027-01-01' },
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

it.each([
  {
    role: 'student',
    membership: { role: 'student', state: 'active' },
    access: null,
    links: [...baseLinks, 'Attendance', 'Roster'],
  },
  {
    role: 'student leader',
    membership: { role: 'student_leader', state: 'active' },
    access: null,
    links: [...baseLinks, 'Attendance', 'Roster'],
  },
  {
    role: 'mentor',
    access: { canView: true, canManageAttendance: true, canManage: false },
    links: mentorLinks,
  },
  {
    role: 'team admin',
    access: { canView: true, canManageAttendance: true, canManage: true },
    links: [
      ...mentorLinks,
      'Branding',
      'Time zone',
      'Admission settings',
      'Attendance settings',
      'Discord',
      'Google',
    ],
  },
  {
    role: 'Team Admin viewed through impersonation',
    impersonatedBy: 'maintainer',
    access: { canView: true, canManageAttendance: true, canManage: true },
    links: [...mentorLinks, 'Attendance settings', 'Discord'],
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
    role: 'active student eligible for first-admin bootstrap',
    membership: { role: 'student', state: 'active' },
    access: { canView: true, canManageAttendance: false, canManage: false, canBootstrap: true },
    links: [...baseLinks, 'Attendance', 'Roster', 'Seasons'],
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
  const { membership, access, failureStatus, links, impersonatedBy } = scenario;
  if (impersonatedBy) {
    vi.mocked(getSession).mockResolvedValue({
      user,
      session: { id: 'session', expiresAt: '2027-01-01', impersonatedBy },
    });
  }
  fetchApi.mockImplementation((url: string) => {
    switch (new URL(url).pathname) {
      case '/api/access/branding':
        return { ok: true, json: async () => ({ branding: null }) };
      case '/api/access/time-zone':
        return { ok: true, json: async () => ({ timeZone: 'America/New_York' }) };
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
  if (links.includes('Member progress')) expectedCategories.push('Reports');
  if (links.includes('Discord')) expectedCategories.push('Administration');
  expect(nav.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual(
    expectedCategories,
  );
  expect(nav.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  expect(
    within(screen.getByRole('navigation', { name: 'Account' })).getByRole('link', {
      name: 'Profile',
    }),
  ).toHaveAttribute('href', '/profile');
  expect(screen.getByRole('button', { name: 'Sign out of Basecamp' })).toBeVisible();
});

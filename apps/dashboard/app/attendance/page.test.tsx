vi.mock('@/lib/team-time-zone-server', () => ({ getTeamTimeZone: async () => 'America/Chicago' }));

import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, type Mock, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { getAttendanceRecords } from '../../lib/attendance-records';
import { getSession } from '../../lib/auth';
import { getEvents } from '../../lib/events';
import { getActiveRosterMembers, getMemberProfile } from '../../lib/roster';
import AttendancePage from './page';

vi.mock('../../lib/auth', () => ({ getSession: vi.fn() }));
vi.mock('../../lib/attendance-records', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/attendance-records')>()),
  getAttendanceRecords: vi.fn(),
}));
vi.mock('../../lib/events', () => ({ getEvents: vi.fn() }));
vi.mock('../../lib/roster', () => ({
  getActiveRosterMembers: vi.fn(),
  getMemberProfile: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { redirect } from 'next/navigation';

const session = {
  user: { id: 'mentor-1', name: 'Mia Mentor', email: 'mia@example.com' },
  session: { id: 'session-1', expiresAt: '2026-12-01T00:00:00.000Z' },
};
const record = {
  id: 7,
  userId: 'student-1',
  memberName: 'Ada Lovelace',
  memberImage: null,
  eventId: null,
  eventName: null,
  category: 'meeting',
  status: 'normal',
  checkedInAt: '2026-11-05T21:30:00.000Z',
  checkedOutAt: '2026-11-05T23:45:00.000Z',
  hours: 2.25,
  edited: false,
};
const member = (userId: string, name: string, state = 'active') => ({
  id: 1,
  userId,
  name,
  image: null,
  role: 'student',
  studentExperience: 'rookie',
  state,
});

function searchParams(params: Record<string, string | string[]> = {}) {
  return Promise.resolve(params) as never;
}

async function renderPage(params: Record<string, string | string[]> = {}) {
  const page = await AttendancePage({ searchParams: searchParams(params) });
  await act(async () => {
    renderDashboard(page);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  (getSession as Mock).mockResolvedValue(session);
  (getMemberProfile as Mock).mockResolvedValue({
    name: 'Mia Mentor',
    preferredName: 'Mia Mentor',
  });
  (getAttendanceRecords as Mock).mockResolvedValue({ records: [record], truncated: false });
  (getEvents as Mock).mockResolvedValue([]);
  (getActiveRosterMembers as Mock).mockResolvedValue([
    member('student-2', 'Grace Hopper'),
    member('student-1', 'Ada Lovelace'),
  ]);
});

it('redirects to sign-in without a session', async () => {
  (getSession as Mock).mockResolvedValue(null);

  await expect(AttendancePage({ searchParams: searchParams() })).rejects.toThrow('NEXT_REDIRECT');
  expect(redirect).toHaveBeenCalledWith('/auth');
  expect(getMemberProfile).not.toHaveBeenCalled();
  expect(getAttendanceRecords).not.toHaveBeenCalled();
});

it('sends members without a preferred name to onboarding', async () => {
  (getMemberProfile as Mock).mockResolvedValue({ name: 'Mia Mentor', preferredName: null });

  await expect(AttendancePage({ searchParams: searchParams() })).rejects.toThrow('NEXT_REDIRECT');
  expect(redirect).toHaveBeenCalledWith('/onboarding');
  expect(getAttendanceRecords).not.toHaveBeenCalled();
});

it('loads records for the search filters and offers active members to add', async () => {
  await renderPage({ q: 'ada', from: '2026-11-01', status: ['excused', 'manual'] });

  expect(getAttendanceRecords).toHaveBeenCalledWith(
    {
      q: 'ada',
      from: '2026-11-01',
      to: undefined,
      status: undefined,
    },
    'America/Chicago',
  );
  expect(screen.getByRole('heading', { name: 'Attendance' })).toBeInTheDocument();
  expect(screen.getByText('2h 15m')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Add record' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Member' }));
  const memberOptions = screen.getAllByRole('option').map((option) => option.textContent);
  expect(memberOptions).toEqual(['Ada Lovelace', 'Grace Hopper']);
});

it('identifies members by preferred and account names when adding a record', async () => {
  (getActiveRosterMembers as Mock).mockResolvedValue([
    { ...member('student-1', 'Ada Lovelace'), preferredName: 'Sam Rivers' },
  ]);

  await renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Add record' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Member' }));

  expect(screen.getByRole('option', { name: 'Sam Rivers (Ada Lovelace)' })).toBeInTheDocument();
});

it('tells members without mentor access where their own hours are', async () => {
  (getAttendanceRecords as Mock).mockResolvedValue('forbidden');

  await renderPage();

  expect(screen.getByText('Attendance management is for mentors')).toBeInTheDocument();
  expect(getActiveRosterMembers).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Add record' })).not.toBeInTheDocument();
});

it('disables adding records when the roster cannot be loaded', async () => {
  (getActiveRosterMembers as Mock).mockResolvedValue(null);
  (getEvents as Mock).mockResolvedValue(null);

  await renderPage();

  expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
  expect(await screen.findByText(/Editor options unavailable/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add record' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Edit record/ })).not.toBeInTheDocument();
});

it('explains when attendance could not be loaded', async () => {
  (getAttendanceRecords as Mock).mockResolvedValue(null);

  await renderPage();

  expect(screen.getByText('Attendance could not be loaded')).toBeInTheDocument();
  expect(screen.getByText('Reload the page to try again.')).toBeInTheDocument();
});

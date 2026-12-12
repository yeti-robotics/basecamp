import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AttendanceOverview } from '@/lib/attendance';
import type { OutreachOpportunity, OutreachView } from '@/lib/outreach';
import { OutreachDashboard } from './OutreachDashboard';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('../../lib/csv', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/csv')>()),
  downloadCsv: vi.fn(),
}));

const upcoming: OutreachOpportunity = {
  id: 1,
  seasonId: 1,
  seasonName: 'Fixture Season',
  name: 'Community demo',
  description: 'Demonstrate the robot',
  location: 'Library',
  startsAt: '2026-11-10T15:00:00Z',
  endsAt: '2026-11-10T17:00:00Z',
  registrationClosesAt: '2026-11-10T13:00:00Z',
  status: 'scheduled',
  capacity: 3,
  supervisorUserId: 'mentor',
  supervisor: 'Fixture Mentor',
  registeredAt: null,
  withdrawnAt: null,
  registeredCount: 0,
  creditedHours: 0,
};
const completed = {
  ...upcoming,
  id: 2,
  name: 'Completed outreach',
  startsAt: '2026-11-01T15:00:00Z',
  endsAt: '2026-11-01T17:00:00Z',
  registeredAt: '2026-10-30T15:00:00Z',
  creditedHours: 2,
};
const view: OutreachView = {
  seasonId: 1,
  canManage: false,
  canRegister: true,
  opportunities: [upcoming, completed],
  supervisors: [{ id: 'mentor', name: 'Fixture Mentor' }],
};
const overview: AttendanceOverview = {
  season: { id: 1, name: 'Fixture Season' },
  hours: { meeting: 0, outreach: 2, total: 2 },
  requirements: { meeting: null, outreach: 50 },
  recentActivity: [],
};
const now = '2026-11-05T12:00:00Z';

const fetchMock = vi.fn();
const response = (value: unknown, ok = true) => ({ ok, json: async () => value });

beforeEach(() => {
  refresh.mockReset();
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

it('shows goal progress and personal history, and submits registration separately', async () => {
  fetchMock.mockResolvedValue(response({ registered: true }));
  const screenView = render(<OutreachDashboard view={view} overview={overview} now={now} />);
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '2 of 50 hours');
  expect(screen.getByText('2 hours approved')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Create opportunity' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith('/api/outreach/1/register', {
      method: 'POST',
      cache: 'no-store',
    }),
  );
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  screenView.rerender(
    <OutreachDashboard
      view={{ ...view, opportunities: [{ ...upcoming, registeredAt: now }, completed] }}
      overview={overview}
      now={now}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenLastCalledWith('/api/outreach/1/withdraw', {
      method: 'POST',
      cache: 'no-store',
    }),
  );
});

it('shows a friendly message when registration is denied', async () => {
  fetchMock.mockResolvedValue(response({ message: 'This opportunity is full' }, false));
  render(<OutreachDashboard view={view} overview={null} now={now} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));
  expect(await screen.findByText('This opportunity is full')).toBeVisible();
  expect(screen.getByText('Progress could not be loaded.')).toBeVisible();
  expect(refresh).not.toHaveBeenCalled();
});

it('edits or creates an opportunity from the same validated form', async () => {
  fetchMock.mockResolvedValue(response({ id: 1 }));
  render(
    <OutreachDashboard
      view={{ ...view, canManage: true, canRegister: false }}
      overview={null}
      now={now}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create opportunity' }));
  expect(screen.getByLabelText('Supervising mentor')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit opportunity' }));
  fireEvent.change(screen.getByLabelText('Capacity'), { target: { value: '5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save opportunity' }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  const call = fetchMock.mock.calls[0];
  if (!call) throw new Error('Expected a request to save the opportunity');
  const [path, options] = call;
  expect(path).toBe('/api/outreach/1');
  expect(options.method).toBe('PUT');
  expect(JSON.parse(options.body)).toMatchObject({ capacity: 5, supervisorUserId: 'mentor' });
});

it('records approved time, loads the audit entry, and offers the participant CSV', async () => {
  const person = {
    userId: 'student',
    name: 'Fixture Student',
    registeredAt: now,
    withdrawnAt: null,
    attendanceId: null,
    creditedHours: 0,
  };
  const approved = { ...person, attendanceId: 9, creditedHours: 2 };
  fetchMock
    .mockResolvedValueOnce(response([person]))
    .mockResolvedValueOnce(response({ attendanceId: 9 }))
    .mockResolvedValueOnce(response([approved]))
    .mockResolvedValueOnce(
      response([{ id: 1, actorName: 'Mentor', reason: 'Verified shift', createdAt: now }]),
    );
  render(
    <OutreachDashboard
      view={{ ...view, canManage: true, canRegister: false, opportunities: [completed] }}
      overview={null}
      now={now}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Participants' }));
  const panel = screen.getByRole('region', { name: 'Participants' });
  fireEvent.click(await within(panel).findByRole('button', { name: 'Approve hours' }));
  fireEvent.change(within(panel).getByLabelText('Reason'), { target: { value: 'Verified shift' } });
  fireEvent.click(within(panel).getByRole('button', { name: 'Save credit' }));
  expect(await within(panel).findByText('2 hours approved')).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/outreach/2/participants/student/credit',
    expect.objectContaining({ method: 'POST' }),
  );
  fireEvent.click(within(panel).getByRole('button', { name: 'Credit history' }));
  expect(await within(panel).findByText(/Verified shift/)).toBeVisible();
  fireEvent.click(within(panel).getByRole('button', { name: 'Export participation CSV' }));
});

it('allows staff to add and remove eligible participants', async () => {
  const person = {
    userId: 'student',
    name: 'Fixture Student',
    registeredAt: now,
    withdrawnAt: null,
  };
  fetchMock
    .mockResolvedValueOnce(response([]))
    .mockResolvedValueOnce(response([{ id: 'student', name: 'Fixture Student' }]))
    .mockResolvedValueOnce(response({ registered: true }))
    .mockResolvedValueOnce(response([person]))
    .mockResolvedValueOnce(response({ registered: false }))
    .mockResolvedValueOnce(response([{ ...person, withdrawnAt: now }]));
  render(
    <OutreachDashboard
      view={{ ...view, canManage: true, canRegister: false, opportunities: [upcoming] }}
      overview={null}
      now={now}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Participants' }));
  const panel = screen.getByRole('region', { name: 'Participants' });
  fireEvent.change(await within(panel).findByLabelText('Add eligible student'), {
    target: { value: 'student' },
  });
  fireEvent.click(within(panel).getByRole('button', { name: 'Add participant' }));
  fireEvent.click(await within(panel).findByRole('button', { name: 'Remove' }));
  expect(await within(panel).findByText('Withdrawn')).toBeVisible();
});

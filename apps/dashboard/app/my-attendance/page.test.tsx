vi.mock('@/lib/team-time-zone-server', () => {
  const zone = Promise.resolve('America/New_York');
  return { getTeamTimeZone: () => zone };
});

import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import MemberProgressPage from '../reports/member-progress/page';
import MyAttendancePage from './page';
import { RequestAbsence } from './RequestAbsence';

const refresh = vi.hoisted(() => vi.fn());
const fetchApi = vi.fn<typeof fetch>();

vi.mock('next/headers', () => ({ headers: () => new Headers({ cookie: 'session=fixture' }) }));
vi.mock('next/cache', () => ({ refresh }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/lib/require-member', () => ({ requireMember: vi.fn() }));
vi.mock('@/app/WebAttendance', () => ({ WebAttendance: () => <h2>Sign in</h2> }));

const buildAt = '2026-12-01T22:00:00.000Z';
const endAt = '2026-12-01T23:30:00.000Z';
const record = {
  id: 1,
  name: 'Build night',
  status: 'normal',
  checkedInAt: buildAt,
  checkedOutAt: endAt,
};
const learner = {
  id: 'member',
  name: 'Riley Student',
  leader: true,
  earned: 13,
  required: 14.45,
  behind: 1.45,
};
const onTrack = {
  ...learner,
  id: 'another',
  name: 'Taylor Student',
  leader: false,
  required: 12.75,
  behind: 0,
};
const overview = {
  season: { id: 1, name: 'Winter season' },
  hours: { meeting: 1.5, outreach: 7, total: 8.5 },
  requirements: { track: 'leadership' },
  progress: { expectedHours: { member: 12.75, leadership: 14.45 } },
};
const ownRequests = {
  canRequest: true,
  meetings: [{ id: 17, name: 'Next build', startsAt: buildAt }],
  requests: [
    {
      id: 12,
      eventName: 'Earlier build',
      startsAt: buildAt,
      reason: 'School event',
      decision: 'approved',
    },
  ],
};

beforeEach(() => {
  refresh.mockReset();
  fetchApi.mockReset();
  vi.stubGlobal('fetch', fetchApi);
});
afterEach(() => vi.unstubAllGlobals());

it('shows meeting-only history, season pace, and past requests, then submits a new request', async () => {
  fetchApi.mockImplementation(async (input, init) => {
    const path = String(input);
    if (path.endsWith('/overview')) return Response.json(overview);
    if (path.endsWith('/absence-requests')) {
      return init?.method === 'POST'
        ? Response.json({ id: 13 }, { status: 201 })
        : Response.json(ownRequests);
    }
    if (path.endsWith('/records/mine?category=meeting&page=2')) {
      return Response.json({
        records: [
          record,
          { ...record, id: 2, name: 'Open build', checkedOutAt: null },
          { ...record, id: 4, name: 'Previous visit', checkedOutAt: null, session: 'missing' },
          { ...record, id: 3, name: 'Excused build', status: 'excused' },
        ],
        hasMore: true,
      });
    }
    throw new Error(`Unexpected API request: ${path}`);
  });
  await act(async () => {
    renderDashboard(await MyAttendancePage({ searchParams: Promise.resolve({ page: '2' }) }));
  });

  const hours = screen.getByRole('region', { name: 'Meeting hours' });
  expect(hours).toHaveTextContent('1 h 30 min');
  expect(hours).toHaveTextContent('14 h 27 min required to date');
  expect(hours).not.toHaveTextContent('Outreach');
  const history = within(screen.getByRole('region', { name: 'Attendance history' }));
  expect(history.getByRole('heading', { level: 3 })).toHaveTextContent('December 1, 2026');
  expect(history.getByText('1 h 30 min')).toBeVisible();
  expect(history.getByText('Signed in')).toBeVisible();
  expect(history.getByText('Missing sign-out')).toBeVisible();
  expect(history.getByText('Excused')).toBeVisible();
  expect(history.getByRole('link', { name: 'Newer records' })).toHaveAttribute(
    'href',
    '/my-attendance?page=1#history',
  );
  expect(history.getByRole('link', { name: 'Older records' })).toHaveAttribute(
    'href',
    '/my-attendance?page=3#history',
  );
  expect(fetchApi).toHaveBeenCalledWith(
    expect.stringMatching(/records\/mine\?category=meeting&page=2$/),
    expect.objectContaining({ cache: 'no-store' }),
  );

  expect(screen.getByText('Approved')).toBeVisible();
  fireEvent.click(screen.getByText('Request an absence'));
  fireEvent.change(screen.getByLabelText('Meeting', { exact: true }), { target: { value: '17' } });
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: '  Family event  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
  expect(await screen.findByText('Absence request sent.')).toBeVisible();
  expect(fetchApi).toHaveBeenLastCalledWith(
    expect.stringMatching(/\/api\/attendance\/absence-requests$/),
    expect.objectContaining({
      method: 'POST',
      body: '{"eventId":17,"reason":"Family event"}',
    }),
  );
  expect(refresh).toHaveBeenCalledOnce();
});

it('keeps the sign-in form reachable and offers retry when attendance data cannot load', async () => {
  fetchApi.mockRejectedValue(new Error('Network unavailable'));
  await act(async () => {
    renderDashboard(await MyAttendancePage({ searchParams: Promise.resolve({ page: 'bad' }) }));
  });
  expect(screen.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(screen.getByText('Couldn’t load absence requests.')).toBeVisible();
  expect(screen.getByText('Couldn’t load attendance history.')).toBeVisible();
  expect(screen.getByText('Your hours are temporarily unavailable.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading history' }));
  expect(refresh).toHaveBeenCalledOnce();
});

it('shows a pending student’s shortfall and sends the reviewer’s decision', async () => {
  fetchApi
    .mockResolvedValueOnce(Response.json([learner, onTrack]))
    .mockResolvedValueOnce(
      Response.json([
        {
          id: 7,
          userId: 'member',
          name: 'Riley Student',
          preferredName: 'Riley',
          eventName: 'Build night',
          startsAt: buildAt,
          reason: 'Family event',
          decision: null,
        },
      ]),
    )
    .mockResolvedValueOnce(Response.json({ message: 'Please try again' }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ decision: 'approved' }));
  await act(async () => {
    renderDashboard(await MemberProgressPage({ searchParams: Promise.resolve({}) }));
  });
  const queue = within(screen.getByRole('region', { name: 'Pending absence requests' }));
  expect(queue.getByText('Riley')).toBeVisible();
  expect(queue.getByText('1.45 h behind')).toBeVisible();
  expect(screen.getByRole('row', { name: /Riley Student/ })).toHaveTextContent('Student leader');
  expect(screen.queryByRole('row', { name: /Taylor Student/ })).not.toBeInTheDocument();
  fireEvent.click(queue.getByRole('button', { name: 'Decline' }));
  expect(await queue.findByRole('alert')).toHaveTextContent('Please try again');
  expect(queue.getByRole('button', { name: 'Approve' })).toBeEnabled();
  fireEvent.click(queue.getByRole('button', { name: 'Approve' }));
  expect(await queue.findByRole('status')).toHaveTextContent('Saving decision');
  await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(fetchApi).toHaveBeenLastCalledWith(
    expect.stringMatching(/\/api\/attendance\/absence-requests\/7$/),
    expect.objectContaining({
      method: 'PATCH',
      body: '{"decision":"approved"}',
    }),
  );
});

it('includes on-track students when the reviewer asks for all members', async () => {
  fetchApi.mockResolvedValueOnce(Response.json([onTrack])).mockResolvedValueOnce(Response.json([]));
  await act(async () => {
    renderDashboard(await MemberProgressPage({ searchParams: Promise.resolve({ view: 'all' }) }));
  });
  expect(screen.getByRole('row', { name: /Taylor Student/ })).toHaveTextContent('On track');
  expect(screen.getByRole('link', { name: 'All members' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByText('No pending requests.')).toBeVisible();
});

it('does not fetch absence details when access to the report is denied', async () => {
  fetchApi.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await act(async () => {
    renderDashboard(await MemberProgressPage({ searchParams: Promise.resolve({}) }));
  });
  expect(screen.getByText('This report is available to mentors and Team Admins.')).toBeVisible();
  expect(fetchApi).toHaveBeenCalledOnce();
});

it('shows the assigned attendance target without rounding a near miss up to a pass', async () => {
  fetchApi.mockImplementation(async (input) => {
    if (String(input).endsWith('/overview'))
      return Response.json({
        ...overview,
        requirements: { track: 'member' },
        progress: {
          ...overview.progress,
          completedMeetings: 3,
          excusedMeetings: 0,
          remainingSeconds: 1,
        },
        eligibility: {
          eligible: false,
          calculatedEligible: false,
          override: null,
          results: [
            {
              metric: 'attendance',
              audience: 'member',
              threshold: 75,
              enabled: true,
              operator: 'gte',
              actual: 74.999,
              met: false,
            },
          ],
        },
      });
    if (String(input).endsWith('/absence-requests')) return Response.json(ownRequests);
    return Response.json({ records: [], hasMore: false });
  });
  await act(async () => {
    renderDashboard(await MyAttendancePage({ searchParams: Promise.resolve({}) }));
  });
  const summary = screen.getByRole('region', { name: 'Competition eligibility' });
  expect(summary).toHaveTextContent('Ineligible');
  expect(screen.getByRole('region', { name: 'Meeting hours' })).toHaveTextContent(
    '1 second behind',
  );
  expect(summary).toHaveTextContent('74.99% attended · 75% required');
  expect(summary).not.toHaveTextContent('Admin override');
});

it('keeps a one-second shortfall visible in the behind-schedule report', async () => {
  fetchApi
    .mockResolvedValueOnce(
      Response.json([{ ...learner, earned: 0.75, required: 0.75, behind: 1 / 3600 }]),
    )
    .mockResolvedValueOnce(Response.json([]));
  await act(async () => {
    renderDashboard(await MemberProgressPage({ searchParams: Promise.resolve({}) }));
  });
  expect(screen.getByText('1 second behind')).toBeVisible();
});

it('shows separate competition targets and preserves an admin override', async () => {
  const eligibility = {
    eligible: true,
    calculatedEligible: false,
    override: true,
    noMeetings: false,
    results: [
      { metric: 'outreach', actual: 20, threshold: 50, met: false },
      { metric: 'attendance', actual: 84.999, threshold: 85, met: false },
    ],
  };
  fetchApi
    .mockResolvedValueOnce(Response.json([{ ...learner, eligibility }]))
    .mockResolvedValueOnce(Response.json([]));
  await act(async () => {
    renderDashboard(await MemberProgressPage({ searchParams: Promise.resolve({}) }));
  });
  const row = within(screen.getByRole('row', { name: /Riley Student/ }));
  expect(row.getByRole('cell', { name: /84.99%.*85%/ })).not.toHaveTextContent('Outreach');
  expect(row.getByRole('cell', { name: /20.*50 h/ })).not.toHaveTextContent('Attendance');
  expect(row.getByText('Eligible')).toBeVisible();
  expect(row.getByText('Admin override')).toBeVisible();
});

it('keeps authorized standings when pending absences are unavailable', async () => {
  fetchApi
    .mockResolvedValueOnce(Response.json([learner]))
    .mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    renderDashboard(await MemberProgressPage({ searchParams: Promise.resolve({}) }));
  });
  expect(screen.getByRole('row', { name: /Riley Student/ })).toBeVisible();
  expect(screen.getByText('Absence requests are temporarily unavailable.')).toBeVisible();
});

it('does not fetch pending requests when the report is unavailable', async () => {
  fetchApi.mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    renderDashboard(await MemberProgressPage({ searchParams: Promise.resolve({}) }));
  });
  expect(screen.getByText(/Attendance could not be loaded/)).toBeVisible();
  expect(fetchApi).toHaveBeenCalledOnce();
});

it('keeps the absence draft after a rejected write and resets it on successful retry', async () => {
  fetchApi
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ id: 13 }, { status: 201 }));
  renderDashboard(
    <RequestAbsence
      meetings={[{ id: 10, name: 'Earlier', startsAt: buildAt }, ...ownRequests.meetings]}
    />,
  );
  const meeting = screen.getByLabelText('Meeting', { exact: true });
  const reason = screen.getByLabelText('Reason');
  const submit = screen.getByRole('button', { name: 'Send request' });
  fireEvent.change(meeting, { target: { value: '17' } });
  fireEvent.change(reason, { target: { value: 'Family event' } });
  fireEvent.click(submit);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the absence request.');
  expect(reason).toHaveValue('Family event');
  expect(meeting).toHaveValue('17');
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(submit);
  expect(await screen.findByText('Absence request sent.')).toBeVisible();
  expect(reason).toHaveValue('');
  expect(meeting).toHaveValue('');
  expect(refresh).toHaveBeenCalledOnce();
  expect(fetchApi).toHaveBeenCalledTimes(2);
});

it('rejects whitespace-only absence reasons before sending a write', async () => {
  renderDashboard(<RequestAbsence meetings={ownRequests.meetings} />);
  fireEvent.change(screen.getByLabelText('Meeting', { exact: true }), { target: { value: '17' } });
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: '   ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('enter a reason');
  expect(fetchApi).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});

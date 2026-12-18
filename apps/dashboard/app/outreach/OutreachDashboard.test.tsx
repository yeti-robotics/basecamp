import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AttendanceOverview } from '@/lib/attendance';
import type { OutreachOpportunity, OutreachView } from '@/lib/outreach';
import { renderDashboard } from '@/src/render-dashboard';
import { OutreachDashboard } from './OutreachDashboard';
import { Programs } from './Programs';
import { SeasonProgress } from './SeasonProgress';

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
  swaps: [],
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
  const screenView = renderDashboard(
    <OutreachDashboard view={view} progress={<SeasonProgress overview={overview} />} now={now} />,
  );
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '2 of 50 hours');
  expect(screen.getByRole('tab', { name: 'Upcoming 1' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByRole('article', { name: 'Completed outreach' })).toBeNull();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Past 1' }), { button: 0 });
  expect(screen.getByText('2 hours approved')).toBeVisible();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Upcoming 1' }), { button: 0 });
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
      progress={<SeasonProgress overview={overview} />}
      now={now}
    />,
  );
  expect(screen.getByRole('tab', { name: 'Upcoming 0' })).toBeVisible();
  expect(screen.getByText(upcoming.name)).not.toBeVisible();
  fireEvent.click(screen.getByText(/My commitments/));
  expect(screen.getByRole('button', { name: 'Request swap' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
});

it('keeps unavailable dates out of the student list and restores them on demand', () => {
  const opportunities = [
    { ...upcoming, programId: 5, registeredAt: completed.registeredAt, withdrawnAt: now },
    { ...upcoming, id: 3, name: 'Full club', programId: 5, registeredCount: 3 },
    { ...upcoming, id: 4, name: 'Closed demo', registrationClosesAt: now },
    { ...upcoming, id: 5, name: 'Other season', seasonId: 2 },
    completed,
  ];
  renderDashboard(<OutreachDashboard view={{ ...view, opportunities }} now={now} />);
  expect(screen.getByRole('tab', { name: 'Upcoming 1' })).toBeVisible();
  expect(screen.getByText(/Open opportunities/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Sign up' })).toBeEnabled();
  expect(screen.getAllByRole('article')).toHaveLength(1);
  const toggle = screen.getByRole('checkbox', { name: 'Show all upcoming events' });
  fireEvent.click(toggle);
  expect(screen.getAllByRole('article')).toHaveLength(4);
  expect(screen.getByText('Full club')).toBeVisible();
  expect(screen.getByText('Closed demo')).toBeVisible();
  expect(screen.getByText('Other season')).toBeVisible();
  expect(screen.queryByText(completed.name)).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getAllByRole('article')).toEqual([
    screen.getByRole('article', { name: upcoming.name }),
  ]);
});

it('keeps full events manageable for staff who can also register', () => {
  const opportunities = [{ ...upcoming, registeredCount: upcoming.capacity }];
  renderDashboard(
    <OutreachDashboard view={{ ...view, opportunities, canManage: true }} now={now} />,
  );
  expect(screen.getByRole('tab', { name: 'Upcoming 1' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Participants' })).toBeEnabled();
});

it('lets the registered student choose a replacement and reports a rejected request', async () => {
  fetchMock
    .mockResolvedValueOnce(response([{ id: 'replacement', name: 'Replacement Student' }]))
    .mockResolvedValueOnce(response({ message: 'The replacement is already registered' }, false))
    .mockResolvedValueOnce(response({ id: 9 }));
  renderDashboard(
    <OutreachDashboard
      view={{ ...view, opportunities: [{ ...upcoming, registeredAt: now }] }}
      now={now}
    />,
  );
  fireEvent.click(screen.getByText(/My commitments/));
  fireEvent.click(screen.getByRole('button', { name: 'Request swap' }));
  fireEvent.change(await screen.findByLabelText('Replacement'), {
    target: { value: 'replacement' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Send swap request' }));
  expect(await screen.findByText('The replacement is already registered')).toBeVisible();
  expect(screen.getByText('Registered', { exact: true })).toBeVisible();
  expect(screen.getByLabelText('Replacement')).toHaveValue('replacement');
  fireEvent.click(screen.getByRole('button', { name: 'Send swap request' }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(fetchMock).toHaveBeenLastCalledWith('/api/outreach/1/swaps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ incomingUserId: 'replacement' }),
    cache: 'no-store',
  });
});

it('prioritizes incoming swaps on full dates after signup closes and refreshes on acceptance', async () => {
  fetchMock.mockResolvedValue(response({ status: 'accepted' }));
  renderDashboard(
    <OutreachDashboard
      view={{
        ...view,
        opportunities: [
          { ...upcoming, id: 3, name: 'Open demo' },
          { ...upcoming, registeredCount: 3, registrationClosesAt: now },
          { ...upcoming, id: 4, name: 'Declined swap', registeredCount: 3 },
        ],
        swaps: [
          { id: 9, eventId: 1, direction: 'incoming', status: 'pending', otherName: 'Sender' },
          { id: 10, eventId: 4, direction: 'incoming', status: 'declined', otherName: 'Sender' },
        ],
      }}
      now={now}
    />,
  );
  expect(screen.getByRole('tab', { name: 'Upcoming 2' })).toBeVisible();
  expect(screen.getByText(/Swap requests/)).toBeVisible();
  expect(screen.getAllByRole('article')).toEqual([
    screen.getByRole('article', { name: upcoming.name }),
    screen.getByRole('article', { name: 'Open demo' }),
  ]);
  expect(screen.getByText('Sender asked you to take their spot.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Accept swap' }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(fetchMock).toHaveBeenLastCalledWith('/api/outreach/1/swaps/9/accept', {
    method: 'POST',
    cache: 'no-store',
  });
});

it('shows a friendly message when registration is denied', async () => {
  fetchMock.mockResolvedValue(response({ message: 'This opportunity is full' }, false));
  renderDashboard(
    <OutreachDashboard view={view} progress={<SeasonProgress overview={null} />} now={now} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));
  expect(await screen.findByText('This opportunity is full')).toBeVisible();
  expect(screen.getByText('Progress could not be loaded.')).toBeVisible();
  expect(refresh).not.toHaveBeenCalled();
});

it('edits or creates an opportunity from the same validated form', async () => {
  fetchMock.mockResolvedValue(response({ id: 1 }));
  renderDashboard(
    <OutreachDashboard view={{ ...view, canManage: true, canRegister: false }} now={now} />,
  );
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Past 1' }), { button: 0 });
  fireEvent.click(screen.getByRole('button', { name: 'Create opportunity' }));
  expect(screen.getByLabelText('Name')).toHaveFocus();
  const supervisor = screen.getByLabelText('Supervising mentor (optional)');
  expect(supervisor).toHaveValue('');
  expect(supervisor).not.toBeRequired();
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Open house' } });
  fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'School' } });
  fireEvent.change(screen.getByLabelText('Start'), { target: { value: '2026-11-15T12:00' } });
  fireEvent.change(screen.getByLabelText('End'), { target: { value: '2026-11-15T13:00' } });
  fireEvent.change(screen.getByLabelText('Registration deadline'), {
    target: { value: '2026-11-15T11:00' },
  });
  fireEvent.change(screen.getByLabelText('Capacity'), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save opportunity' }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/outreach',
    expect.objectContaining({ method: 'POST' }),
  );
  const createCall = fetchMock.mock.calls[0];
  if (!createCall) throw new Error('Expected a request to create the opportunity');
  expect(JSON.parse(createCall[1].body)).toMatchObject({ supervisorUserId: null });
  expect(screen.getByRole('tab', { name: 'Upcoming 1' })).toHaveAttribute('aria-selected', 'true');

  fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Community demo' }), {
    key: 'Enter',
  });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit opportunity' }));
  await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus());
  fireEvent.change(screen.getByLabelText('Capacity'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Supervising mentor (optional)'), {
    target: { value: '' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save opportunity' }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  const editCall = fetchMock.mock.calls[1];
  if (!editCall) throw new Error('Expected a request to edit the opportunity');
  const [path, options] = editCall;
  expect(path).toBe('/api/outreach/1');
  expect(options.method).toBe('PUT');
  expect(JSON.parse(options.body)).toMatchObject({ capacity: 5, supervisorUserId: null });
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
  renderDashboard(
    <OutreachDashboard
      view={{ ...view, canManage: true, canRegister: false, opportunities: [completed] }}
      now={now}
    />,
  );
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Past 1' }), { button: 0 });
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

it('allows staff to add eligible participants', async () => {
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
    .mockResolvedValueOnce(response([]));
  renderDashboard(
    <OutreachDashboard
      view={{ ...view, canManage: true, canRegister: false, opportunities: [upcoming] }}
      now={now}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Participants' }));
  const panel = screen.getByRole('region', { name: 'Participants' });
  fireEvent.change(await within(panel).findByLabelText('Add eligible student'), {
    target: { value: 'student' },
  });
  fireEvent.click(within(panel).getByRole('button', { name: 'Add participant' }));
  expect(await within(panel).findByText('Registered')).toBeVisible();
  expect(
    fetchMock.mock.calls.filter(([url]) => url.endsWith('eligible-participants')),
  ).toHaveLength(2);
  expect(within(panel).queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
});

it('sorts scheduled rows by start time and displays opportunities with no supervising mentor', () => {
  const later = {
    ...upcoming,
    id: 3,
    name: 'Open house',
    startsAt: '2026-11-15T02:00:00Z',
    endsAt: '2026-11-15T04:00:00Z',
    supervisorUserId: null,
    supervisor: null,
  };
  renderDashboard(
    <OutreachDashboard view={{ ...view, opportunities: [later, completed, upcoming] }} now={now} />,
  );
  const tab = within(screen.getByRole('tabpanel', { name: 'Upcoming 2' }));
  const openHouse = tab.getByRole('article', { name: 'Open house' });
  expect(tab.getAllByRole('article')).toEqual([
    tab.getByRole('article', { name: 'Community demo' }),
    openHouse,
  ]);
  expect(within(openHouse).getByText('Supervising mentor: Unassigned')).toBeVisible();
  expect(
    within(openHouse).getByText('Saturday, November 14, 2026 · 9:00 PM – 11:00 PM ET'),
  ).toBeVisible();
});

it('confirms cancellation from the opportunity actions menu', async () => {
  fetchMock.mockResolvedValue(response({ cancelled: true }));
  renderDashboard(<OutreachDashboard view={{ ...view, canManage: true }} now={now} />);
  const actions = screen.getByRole('button', { name: 'Actions for Community demo' });
  fireEvent.keyDown(actions, { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Cancel opportunity' }));
  const dialog = screen.getByRole('alertdialog', { name: 'Cancel “Community demo”?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Go back' }));
  await waitFor(() => expect(actions).toHaveFocus());
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.keyDown(actions, { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Cancel opportunity' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel opportunity' }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith('/api/outreach/1/cancel', {
      method: 'POST',
      cache: 'no-store',
    }),
  );
});

it('reports successful and failed dates independently when signing up for a program', async () => {
  const program = {
    id: 5,
    name: 'Robotics club',
    type: 'school' as const,
    status: 'active' as const,
    description: null,
    partnerName: 'School',
    firstProgram: null,
    teamNumber: null,
    leadUserId: null,
    peopleReached: null,
    allowSwaps: true,
    location: 'School',
  };
  const opportunities = ['11-10', '11-17', '11-24', '12-01', '12-08'].map((day, index) => ({
    ...upcoming,
    programId: program.id,
    id: index + 1,
    startsAt: `2026-${day}T15:00:00Z`,
    endsAt: `2026-${day}T17:00:00Z`,
  }));
  const directory = { programs: [program], students: [], marks: [], memberships: [], season: null };
  fetchMock
    .mockResolvedValueOnce(response({ registered: true }))
    .mockResolvedValueOnce(response({ message: 'Last spot taken' }, false))
    .mockResolvedValueOnce(response({ registered: true }))
    .mockResolvedValueOnce(response({ registered: true }))
    .mockResolvedValueOnce(response({ registered: true }));
  const programView = { ...view, opportunities };
  renderDashboard(
    <OutreachDashboard
      view={programView}
      programs={
        <Programs
          view={programView}
          now={now}
          result={{ data: directory }}
          programId={5}
          initialTab="Schedule"
        />
      }
      now={now}
    />,
  );
  for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box);
  fireEvent.click(screen.getByRole('button', { name: /Sign up for selected dates/ }));
  expect(await screen.findByText(/Nov 10, 2026.*Registered/)).toBeVisible();
  expect(screen.getByText(/Nov 17, 2026.*Last spot taken/)).toBeVisible();
  expect(screen.getByText(/Dec 8, 2026.*Registered/)).toBeVisible();
  expect(refresh).toHaveBeenCalledOnce();
  expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/register'))).toHaveLength(5);
});

it('keeps rows available when the eligible student picker fails', async () => {
  fetchMock
    .mockResolvedValueOnce(response([{ userId: 'a', name: 'Avery' }]))
    .mockResolvedValueOnce(response({ message: 'Picker unavailable' }, false));
  renderDashboard(<OutreachDashboard view={{ ...view, canManage: true }} now={now} />);
  fireEvent.click(screen.getByRole('button', { name: 'Participants' }));
  expect(await screen.findByText('Picker unavailable')).toBeVisible();
  expect(screen.getByText('Avery')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Export participation CSV' })).toBeEnabled();
  expect(screen.queryByLabelText('Add eligible student')).toBeNull();
});

it('cancels superseded credit history and ignores an older response', async () => {
  let resolveFirst!: (value: Response) => void;
  const late = new Promise<Response>((resolve) => {
    resolveFirst = resolve;
  });
  fetchMock
    .mockResolvedValueOnce(
      response([
        { userId: 'a', name: 'Avery', attendanceId: 10 },
        { userId: 'b', name: 'Blair', attendanceId: 11 },
      ]),
    )
    .mockReturnValueOnce(late)
    .mockResolvedValueOnce(response([{ id: 2, reason: 'Second shift', createdAt: now }]));
  renderDashboard(
    <OutreachDashboard view={{ ...view, canManage: true, opportunities: [completed] }} now={now} />,
  );
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Past 1' }), { button: 0 });
  fireEvent.click(screen.getByRole('button', { name: 'Participants' }));
  const buttons = await screen.findAllByRole('button', { name: 'Credit history' });
  fireEvent.click(buttons[0]!);
  fireEvent.click(buttons[1]!);
  expect(await screen.findByText(/Second shift/)).toBeVisible();
  expect(fetchMock.mock.calls[1]?.[1].signal.aborted).toBe(true);
  await act(async () =>
    resolveFirst(Response.json([{ id: 1, reason: 'First shift', createdAt: now }])),
  );
  expect(screen.queryByText(/First shift/)).toBeNull();
  expect(screen.getByText(/Second shift/)).toBeVisible();
});

it.each([
  ['Correct hours', 'PATCH', 9],
  ['Approve hours', 'POST', null],
] as const)(
  'preserves the second 01:30 when changing only checkout in %s',
  async (action, method, attendanceId) => {
    const repeated = '2027-11-07T06:30:00.000Z';
    const opportunity = {
      ...completed,
      timeZone: 'America/New_York',
      startsAt: attendanceId ? '2027-11-07T05:00:00Z' : repeated,
      endsAt: '2027-11-07T08:00:00Z',
    };
    const person = {
      userId: 'student',
      name: 'Fixture Student',
      registeredAt: now,
      withdrawnAt: null,
      attendanceId,
      creditedHours: attendanceId ? 1 : 0,
      checkedInAt: attendanceId ? repeated : null,
      checkedOutAt: attendanceId ? '2027-11-07T07:30:00Z' : null,
    };
    fetchMock
      .mockResolvedValueOnce(response([person]))
      .mockResolvedValueOnce(response({ attendanceId: 9 }))
      .mockResolvedValue(response([person]));
    renderDashboard(
      <OutreachDashboard
        view={{ ...view, canManage: true, canRegister: false, opportunities: [opportunity] }}
        now="2027-11-08T12:00:00Z"
      />,
    );
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Past 1' }), { button: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Participants' }));
    const panel = within(screen.getByRole('region', { name: 'Participants' }));
    fireEvent.click(await panel.findByRole('button', { name: action }));
    fireEvent.change(panel.getByLabelText(/Actual end/), { target: { value: '2027-11-07T02:45' } });
    fireEvent.change(panel.getByLabelText('Reason'), { target: { value: 'Verified checkout' } });
    fireEvent.click(panel.getByRole('button', { name: 'Save credit' }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/outreach/2/participants/student/credit',
      expect.objectContaining({ method }),
    );
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1].body)).toMatchObject({
      checkedInAt: repeated,
      checkedOutAt: '2027-11-07T07:45:00.000Z',
    });
  },
);

it('reports engagement once per completed event and keeps an unknown count distinct from zero', async () => {
  const { downloadCsv } = await import('@/lib/csv');
  const opportunities: OutreachOpportunity[] = [
    { ...completed, engagements: 0 },
    { ...completed, id: 3, engagements: 1 },
    { ...completed, id: 4, engagements: null },
    { ...completed, id: 5, engagements: 8, seasonId: 2 },
    { ...completed, id: 6, engagements: 12, status: 'cancelled' },
    { ...completed, id: 7, programId: 2, engagements: 5 },
    { ...completed, id: 8, endsAt: upcoming.endsAt },
  ];
  renderDashboard(
    <OutreachDashboard
      view={{ ...view, canManage: true, canRegister: false, opportunities }}
      now={now}
    />,
  );
  fireEvent.mouseDown(screen.getByRole('tab', { name: /Past/ }), { button: 0 });
  const report = within(screen.getByRole('region', { name: 'Season engagements' }));
  expect(report.getByText(/6 engagements · 3 of 4 events reported/)).toBeVisible();
  fireEvent.click(report.getByRole('button', { name: 'Export engagements' }));
  expect(downloadCsv).toHaveBeenCalledWith(
    'outreach-engagements-1.csv',
    expect.stringContaining('"2026-11-01","0"'),
  );
  fireEvent.click(screen.getByText('Record engagements'));
  fireEvent.change(screen.getByLabelText('Engagements'), { target: { value: '25' } });
  fireEvent.click(screen.getByText('Cancel'));
  expect(screen.queryByLabelText('Engagements')).toBeNull();
  fireEvent.click(screen.getByText('Record engagements'));
  fetchMock.mockResolvedValue(response({ engagements: 0 }));
  fireEvent.change(screen.getByLabelText('Engagements'), { target: { value: '0' } });
  fireEvent.click(screen.getByText('Save engagements'));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/outreach/4/reach',
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ engagements: 0, previous: null }),
    }),
  );
});

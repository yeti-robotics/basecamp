import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { teamTimeToIso } from '@/lib/dates';
import { TEAM_TIME_ZONE } from '@/lib/team-time-zone';
import { renderDashboard } from '@/src/render-dashboard';
import type { AttendanceRecord } from '../../lib/attendance-records';
import { downloadCsv } from '../../lib/csv';
import type { TeamEvent } from '../../lib/events';
import { AttendanceManager } from './AttendanceManager';

vi.mock('../../lib/csv', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/csv')>()),
  downloadCsv: vi.fn(),
}));

const mockRefresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }));

const members = [
  { userId: 'student-1', name: 'Ada Lovelace' },
  { userId: 'student-2', name: 'Grace Hopper' },
];

const meeting: TeamEvent = {
  id: 3,
  seasonId: 2,
  seasonName: '2026–27',
  name: 'Saturday build session',
  description: null,
  location: 'Robotics lab',
  startsAt: '2026-11-07T14:00:00.000Z',
  endsAt: '2026-11-07T18:00:00.000Z',
  eventType: 'extra_meeting',
  hourCategory: 'meeting',
  status: 'scheduled',
};

function attendanceRecord(overrides: Partial<AttendanceRecord>): AttendanceRecord {
  return {
    id: 1,
    userId: 'student-1',
    memberName: 'Ada Lovelace',
    memberImage: null,
    eventId: null,
    eventName: null,
    category: 'meeting',
    status: 'normal',
    checkedInAt: '2026-11-05T21:30:00.000Z',
    checkedOutAt: '2026-11-05T23:45:00.000Z',
    session: null,
    hours: 2.25,
    edited: false,
    ...overrides,
  };
}

const signedIn = attendanceRecord({ id: 1 });
const forgotSignOut = attendanceRecord({
  id: 2,
  userId: 'student-2',
  memberName: 'Grace Hopper',
  checkedOutAt: null,
  session: 'missing',
  hours: 0,
});
const excused = attendanceRecord({
  id: 3,
  status: 'excused',
  eventId: 3,
  eventName: 'Saturday build session',
  checkedInAt: meeting.startsAt,
  checkedOutAt: meeting.endsAt,
  hours: 4,
  edited: true,
});

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

async function renderManager(
  records: AttendanceRecord[] = [signedIn, forgotSignOut, excused],
  search = {},
  exportQuery = '',
  truncated = false,
) {
  await act(async () => {
    renderDashboard(
      <AttendanceManager
        records={records}
        truncated={truncated}
        editorOptions={Promise.resolve({ members, events: [meeting] })}
        search={search}
        exportQuery={exportQuery}
      />,
    );
  });
}

function row(memberName: string, index = 0) {
  const element = screen.getAllByText(memberName)[index]?.closest('tr');
  if (!element) throw new Error(`No row for ${memberName}`);
  return within(element);
}

async function rowAction(member: string, action: string, index = 0) {
  fireEvent.keyDown(row(member, index).getByRole('button', { name: /Actions for/ }), {
    key: 'Enter',
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: action }));
}

function requestBody(call = 0) {
  const request = (global.fetch as Mock).mock.calls[call]?.[1];
  if (!request) throw new Error(`Expected fetch call ${call + 1}`);
  return JSON.parse(request.body);
}

async function chooseSelect(label: string, option: string) {
  const trigger = screen.getByRole('combobox', { name: label });
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

async function chooseCombobox(label: string, option: string | RegExp) {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

function enterDateTime(label: string, time: string) {
  fireEvent.click(screen.getByRole('button', { name: `${label} date` }));
  fireEvent.click(screen.getByLabelText(/^Today,/));
  fireEvent.change(screen.getByLabelText(`${label} time`), { target: { value: time } });
}

function todayAt(time: string) {
  return teamTimeToIso(
    `${new Intl.DateTimeFormat('sv-SE', { timeZone: TEAM_TIME_ZONE }).format(new Date())}T${time}`,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  global.fetch = vi.fn().mockResolvedValue(jsonResponse({})) as Mock;
});

it('shows credited hours for date markers and keeps exact timing for short visits', async () => {
  const credit = attendanceRecord({
    category: 'outreach',
    status: 'manual',
    checkedOutAt: signedIn.checkedInAt,
    hours: 2.45,
  });
  const timed = attendanceRecord({
    id: 2,
    category: 'outreach',
    checkedOutAt: '2026-11-05T21:30:59.000Z',
    hours: 0.02,
  });

  await renderManager([credit, timed]);

  expect(row('Ada Lovelace').getByText('2h 27m')).toBeInTheDocument();
  expect(row('Ada Lovelace', 1).getByText('<1m')).toBeInTheDocument();
});

it('lists records with their hours, status, and missing sign-outs', async () => {
  await renderManager();

  expect(screen.getByRole('heading', { name: 'Records' })).toBeInTheDocument();
  expect(row('Ada Lovelace').getByText('2h 15m')).toBeInTheDocument();
  expect(row('Ada Lovelace').queryByText('Signed in')).not.toBeInTheDocument();
  expect(row('Grace Hopper').getByText('Missing sign-out')).toBeInTheDocument();
  expect(row('Ada Lovelace', 1).getByText('Excused')).toBeInTheDocument();
  expect(row('Ada Lovelace', 1).getByText('Edited')).toBeInTheDocument();
  expect(row('Ada Lovelace', 1).getByText(/Saturday build session/)).toBeInTheDocument();
});

it('distinguishes an active session from a short completed visit', async () => {
  await renderManager([
    { ...forgotSignOut, session: 'active' },
    { ...signedIn, checkedOutAt: '2026-11-05T21:30:08.000Z', hours: 0 },
  ]);
  expect(row('Grace Hopper').getByText('Signed in')).toBeVisible();
  expect(row('Ada Lovelace').getByText('<1m')).toBeVisible();
});

it('keeps the current filters in the search form and offers to clear them', async () => {
  await renderManager([], { q: 'ada', from: '2026-11-01', status: 'excused' });

  const filters = within(screen.getByRole('form', { name: 'Filter attendance records' }));
  expect(filters.getByLabelText('Member')).toHaveValue('ada');
  expect(filters.getByRole('button', { name: /^Date range/ })).toHaveTextContent('Nov 1');
  expect(filters.getByRole('combobox', { name: 'Record type' })).toHaveTextContent('Excused');
  expect(screen.getByRole('link', { name: 'Clear' })).toHaveAttribute('href', '/attendance');
  expect(screen.getByText('No records match these filters.')).toBeInTheDocument();
});

it('explains the empty state before anyone has signed in', async () => {
  await renderManager([]);

  expect(screen.getByText('Records will appear here when members sign in.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Clear' })).not.toBeInTheDocument();
});

it('warns when only the most recent matches are shown', async () => {
  await renderManager([signedIn], {}, '', true);

  expect(screen.getByText(/Showing the 200 most recent matches/)).toBeInTheDocument();
});

it('adds an excused record from an event with a reason and refreshes', async () => {
  await renderManager();

  fireEvent.click(screen.getByRole('button', { name: 'Add record' }));
  await chooseCombobox('Member', 'Grace Hopper');
  await chooseCombobox('Event (optional)', /Saturday build session/);
  expect(screen.getByRole('combobox', { name: 'Record type for this entry' })).toHaveTextContent(
    'Excused',
  );
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'School band concert' },
  });
  const form = screen.getByLabelText('Reason').closest('form') as HTMLFormElement;
  fireEvent.click(within(form).getByRole('button', { name: 'Add record' }));

  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/attendance/records',
    expect.objectContaining({ method: 'POST', headers: { 'Content-Type': 'application/json' } }),
  );
  expect(requestBody()).toEqual({
    userId: 'student-2',
    eventId: 3,
    checkedInAt: meeting.startsAt,
    checkedOutAt: meeting.endsAt,
    category: 'meeting',
    status: 'excused',
    reason: 'School band concert',
  });
  expect(screen.queryByLabelText('Reason')).not.toBeInTheDocument();
});

it('adds a missed sign-in with times entered by hand', async () => {
  await renderManager();

  fireEvent.click(screen.getByRole('button', { name: 'Add record' }));
  await chooseCombobox('Member', 'Ada Lovelace');
  enterDateTime('Start', '16:30');
  enterDateTime('End', '19:00');
  await chooseSelect('Category', 'Outreach');
  await chooseSelect('Record type for this entry', 'Added by mentor');
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Phone was dead' } });
  const form = screen.getByLabelText('Reason').closest('form') as HTMLFormElement;
  fireEvent.click(within(form).getByRole('button', { name: 'Add record' }));

  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(requestBody()).toEqual({
    userId: 'student-1',
    eventId: null,
    checkedInAt: todayAt('16:30'),
    checkedOutAt: todayAt('19:00'),
    category: 'outreach',
    status: 'manual',
    reason: 'Phone was dead',
  });
});

it('fills in a forgotten sign-out and sends only the changed fields', async () => {
  await renderManager();

  await rowAction('Grace Hopper', 'Edit');
  expect(screen.getByText('Edit Grace Hopper')).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Record type for this entry' })).toHaveTextContent(
    'Sign-in (unchanged)',
  );
  enterDateTime('End', '19:30');
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Forgot to sign out' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(global.fetch).toHaveBeenNthCalledWith(
    1,
    '/api/attendance/records/2',
    expect.objectContaining({ method: 'PATCH' }),
  );
  expect(requestBody()).toEqual({
    checkedOutAt: todayAt('19:30'),
    reason: 'Forgot to sign out',
  });
});

it('can excuse a signed-in record and change its event', async () => {
  await renderManager();

  await rowAction('Ada Lovelace', 'Edit');
  await chooseSelect('Record type for this entry', 'Excused');
  await chooseCombobox('Event (optional)', /Saturday build session/);
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Left for a game' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(requestBody()).toEqual({ status: 'excused', eventId: 3, reason: 'Left for a game' });
});

it('does not send an edit with no changes', async () => {
  await renderManager();

  await rowAction('Ada Lovelace', 'Edit');
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Just checking' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  expect(await screen.findByText('Change at least one field before saving.')).toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalled();
});

it('keeps the form open and shows the API message when saving fails', async () => {
  global.fetch = vi
    .fn()
    .mockResolvedValue(jsonResponse({ message: 'End time must be after start time' }, 400));
  await renderManager();

  await rowAction('Grace Hopper', 'Edit');
  enterDateTime('End', '15:00');
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Typo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  expect(await screen.findByText('End time must be after start time')).toBeInTheDocument();
  expect(mockRefresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByText('Edit Grace Hopper')).not.toBeInTheDocument();
});

it('shows a connection error when the save request fails', async () => {
  global.fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
  await renderManager();

  await rowAction('Grace Hopper', 'Edit');
  enterDateTime('End', '19:30');
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Forgot' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  expect(
    await screen.findByText('The record could not be saved. Check your connection and try again.'),
  ).toBeInTheDocument();
});

it('shows who changed a record, why, and what changed', async () => {
  global.fetch = vi.fn().mockResolvedValue(
    jsonResponse([
      {
        id: 1,
        action: 'record_updated',
        actorName: 'Mia Mentor',
        before: {
          userId: 'student-1',
          checkedInAt: excused.checkedInAt,
          checkedOutAt: excused.checkedOutAt,
          category: 'meeting',
          eventId: null,
          status: 'normal',
        },
        after: {
          userId: 'student-1',
          checkedInAt: excused.checkedInAt,
          checkedOutAt: excused.checkedOutAt,
          category: 'meeting',
          eventId: 3,
          status: 'excused',
        },
        reason: 'Away at a competition',
        createdAt: '2026-11-08T15:00:00.000Z',
      },
    ]),
  );
  await renderManager();

  await rowAction('Ada Lovelace', 'History', 1);

  expect(await screen.findByText('Reason: Away at a competition')).toBeInTheDocument();

  expect(screen.getByText(/by Mia Mentor/)).toBeInTheDocument();
  expect(screen.getByText('Record type: Sign-in → Excused')).toBeInTheDocument();
  expect(screen.getByText('Event: — → Saturday build session')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/attendance/records/3/history',
    expect.objectContaining({ signal: expect.anything() }),
  );

  await rowAction('Ada Lovelace', 'Hide history', 1);
  expect(screen.queryByText('Reason: Away at a competition')).not.toBeInTheDocument();
});

it('shows the creation entry for a record a mentor added', async () => {
  global.fetch = vi.fn().mockResolvedValue(
    jsonResponse([
      {
        id: 2,
        action: 'record_created',
        actorName: null,
        before: null,
        after: null,
        reason: 'Missed sign-in',
        createdAt: '2026-11-08T15:00:00.000Z',
      },
    ]),
  );
  await renderManager();

  await rowAction('Ada Lovelace', 'History');

  expect(await screen.findByText('Reason: Missed sign-in')).toBeInTheDocument();
  expect(screen.getByText('Added', { selector: 'span' })).toBeInTheDocument();
  expect(screen.getByText(/by an unknown user/)).toBeInTheDocument();
});

it('labels mentor-assisted sign-out and stale credit in record history', async () => {
  const before = {
    userId: 'student-1',
    checkedInAt: signedIn.checkedInAt,
    checkedOutAt: null,
    category: 'meeting',
    eventId: null,
    status: 'normal',
  };
  global.fetch = vi.fn().mockResolvedValue(
    jsonResponse([
      {
        id: 3,
        action: 'mentor_signed_out',
        actorName: 'Mia Mentor',
        before,
        after: { ...before, checkedOutAt: signedIn.checkedOutAt },
        reason: 'Mentor-assisted attendance command',
        createdAt: '2026-11-08T15:00:00.000Z',
      },
      {
        id: 4,
        action: 'stale_session_credited',
        actorName: 'Mia Mentor',
        before,
        after: { ...before, checkedOutAt: signedIn.checkedOutAt },
        reason: 'Mentor-assisted attendance command',
        createdAt: '2026-11-08T15:01:00.000Z',
      },
    ]),
  );
  await renderManager();

  await rowAction('Ada Lovelace', 'History');

  expect(await screen.findByText('Signed out by mentor')).toBeInTheDocument();
  expect(screen.getByText('Credited forgotten sign-out')).toBeInTheDocument();
  expect(screen.getAllByText(/End: — →/)).toHaveLength(2);
});

it('explains when a record has no history or the history cannot load', async () => {
  global.fetch = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse([]))
    .mockResolvedValueOnce(jsonResponse({ message: 'Attendance record not found' }, 404));
  await renderManager();

  await rowAction('Ada Lovelace', 'History');
  expect(await screen.findByText('No changes have been made to this record.')).toBeInTheDocument();

  await rowAction('Grace Hopper', 'History');
  expect(await screen.findByText('Attendance record not found')).toBeInTheDocument();
});

describe('attendance CSV export', () => {
  function exportButton() {
    return screen.getByRole('button', { name: 'Export attendance CSV' });
  }

  it('exports all matching API records rather than only the displayed rows', async () => {
    global.fetch = vi.fn().mockResolvedValue(jsonResponse([signedIn, forgotSignOut]));
    await renderManager([signedIn]);

    fireEvent.click(exportButton());

    await waitFor(() => expect(downloadCsv).toHaveBeenCalledTimes(1));
    expect(global.fetch).toHaveBeenCalledWith('/api/attendance/records/export', {
      cache: 'no-store',
    });
    expect(downloadCsv).toHaveBeenCalledWith(
      'attendance-records.csv',
      expect.stringContaining('Ada Lovelace'),
    );
    expect(downloadCsv).toHaveBeenCalledWith(
      'attendance-records.csv',
      expect.stringContaining('Grace Hopper'),
    );
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('uses applied server filters rather than unsubmitted form values', async () => {
    const query = new URLSearchParams({
      q: 'ada',
      from: '2026-11-01T04:00:00.000Z',
      to: '2026-12-01T04:59:59.999Z',
      status: 'excused',
    }).toString();
    global.fetch = vi.fn().mockResolvedValue(jsonResponse([excused]));
    await renderManager([excused], { q: 'ada', status: 'excused' }, query);

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Grace' } });
    fireEvent.click(exportButton());

    await waitFor(() => expect(downloadCsv).toHaveBeenCalledTimes(1));
    expect(global.fetch).toHaveBeenCalledWith(`/api/attendance/records/export?${query}`, {
      cache: 'no-store',
    });
  });

  it('allows exporting when the displayed list is truncated', async () => {
    const records = Array.from({ length: 201 }, (_, id) => attendanceRecord({ id: id + 1 }));
    global.fetch = vi.fn().mockResolvedValue(jsonResponse(records));
    await renderManager([signedIn], {}, '', true);

    fireEvent.click(exportButton());

    await waitFor(() => expect(downloadCsv).toHaveBeenCalledTimes(1));
    const csv = vi.mocked(downloadCsv).mock.calls[0]?.[1];
    expect(csv?.split('\r\n')).toHaveLength(202);
  });

  it('disables duplicate export requests while loading', async () => {
    let resolveRequest: (response: ReturnType<typeof jsonResponse>) => void = () => {};
    global.fetch = vi.fn().mockReturnValue(
      new Promise<ReturnType<typeof jsonResponse>>((resolve) => {
        resolveRequest = resolve;
      }),
    );
    await renderManager();

    fireEvent.click(exportButton());
    const loading = await screen.findByRole('button', { name: 'Exporting…' });
    expect(loading).toBeDisabled();
    fireEvent.click(loading);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    resolveRequest(jsonResponse([signedIn]));
    await waitFor(() => expect(exportButton()).toBeEnabled());
    expect(downloadCsv).toHaveBeenCalledTimes(1);
  });

  it('exports headers for an empty report', async () => {
    global.fetch = vi.fn().mockResolvedValue(jsonResponse([]));
    await renderManager([]);

    fireEvent.click(exportButton());

    await waitFor(() => expect(downloadCsv).toHaveBeenCalledTimes(1));
    const csv = vi.mocked(downloadCsv).mock.calls[0]?.[1];
    expect(csv).toContain('Recorded Hours');
    expect(csv?.split('\r\n')).toHaveLength(1);
  });

  it.each<[number, string]>([
    [400, 'Too many records to export. Narrow the date range and try again.'],
    [403, 'Only active mentors and Team Admins can manage attendance'],
  ])('shows an API error for status %s without downloading', async (status, message) => {
    global.fetch = vi.fn().mockResolvedValue(jsonResponse({ message }, status));
    await renderManager();

    fireEvent.click(exportButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(downloadCsv).not.toHaveBeenCalled();
    expect(exportButton()).toBeEnabled();
  });

  it('handles network failures and permits retrying', async () => {
    global.fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce(jsonResponse([signedIn]));
    await renderManager();

    fireEvent.click(exportButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Attendance could not be exported. Check your connection and try again.',
    );
    expect(downloadCsv).not.toHaveBeenCalled();

    fireEvent.click(exportButton());
    await waitFor(() => expect(downloadCsv).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

it('cancels history when switching records and ignores late errors after a newer result', async () => {
  let finish!: (response: Response) => void;
  const late = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const fetch = vi.fn().mockReturnValueOnce(late).mockResolvedValueOnce(jsonResponse([]));
  global.fetch = fetch;
  await renderManager();
  await rowAction('Ada Lovelace', 'History');
  await rowAction('Grace Hopper', 'History');
  expect(fetch.mock.calls[0]?.[1].signal.aborted).toBe(true);
  expect(await screen.findByText('No changes have been made to this record.')).toBeVisible();
  await act(async () => {
    finish(Response.json({ message: 'Late failure' }, { status: 403 }));
    await late;
  });
  expect(screen.queryByText('Late failure')).not.toBeInTheDocument();
  expect(screen.getByText('No changes have been made to this record.')).toBeVisible();
});

it('keeps the selected record’s history when two successful responses arrive out of order', async () => {
  let resolveFirst!: (response: Response) => void;
  let resolveSecond!: (response: Response) => void;
  const first = new Promise<Response>((resolve) => {
    resolveFirst = resolve;
  });
  const second = new Promise<Response>((resolve) => {
    resolveSecond = resolve;
  });
  const fetch = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
  global.fetch = fetch;
  const entry = {
    action: 'record_updated',
    actorName: 'Mia Mentor',
    before: null,
    after: null,
    createdAt: '2026-11-08T15:00:00.000Z',
  };
  await renderManager();

  const ada = row('Ada Lovelace').getByRole('button', { name: /History/ });
  const grace = row('Grace Hopper').getByRole('button', { name: /History/ });
  fireEvent.click(ada);
  fireEvent.click(grace);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/attendance/records/1/history',
    '/api/attendance/records/2/history',
  ]);

  resolveSecond(Response.json([{ ...entry, id: 2, reason: 'Corrected Grace’s checkout' }]));
  expect(await screen.findByText('Reason: Corrected Grace’s checkout')).toBeVisible();

  await act(async () => {
    resolveFirst(Response.json([{ ...entry, id: 1, reason: 'Corrected Ada’s checkout' }]));
    await first;
  });
  expect(ada).toHaveAttribute('aria-expanded', 'false');
  expect(grace).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Reason: Corrected Grace’s checkout')).toBeVisible();
  expect(screen.queryByText('Reason: Corrected Ada’s checkout')).not.toBeInTheDocument();
});

it('fetches fresh history when reopening the edited record', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse([]))
    .mockResolvedValueOnce(jsonResponse({}))
    .mockResolvedValueOnce(
      jsonResponse([
        {
          id: 1,
          action: 'record_updated',
          actorName: 'Mia Mentor',
          before: null,
          after: null,
          reason: 'Verified checkout time',
          createdAt: '2026-11-08T15:00:00.000Z',
        },
      ]),
    );
  global.fetch = fetch;
  await renderManager();

  const history = row('Grace Hopper').getByRole('button', { name: /History/ });
  fireEvent.click(history);
  expect(await screen.findByText('No changes have been made to this record.')).toBeVisible();

  fireEvent.click(row('Grace Hopper').getByRole('button', { name: /Edit/ }));
  enterDateTime('End', '19:30');
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Verified checkout time' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledOnce());
  expect(history).toHaveAttribute('aria-expanded', 'false');

  fireEvent.click(history);
  expect(await screen.findByText('Reason: Verified checkout time')).toBeVisible();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/attendance/records/2/history',
    '/api/attendance/records/2',
    '/api/attendance/records/2/history',
  ]);
});

import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { OutreachOpportunity } from '@/lib/outreach';
import type { ProgramsView } from '@/lib/programs';
import { renderDashboard } from '@/src/render-dashboard';
import { ProgramAttendance } from './ProgramAttendance';
import { RollCall } from './RollCall';

const session: OutreachOpportunity = {
  id: 2,
  programId: 3,
  seasonId: 1,
  seasonName: 'Spring',
  name: 'FLL club',
  description: null,
  location: 'School',
  startsAt: '2026-05-08T17:00:00Z',
  endsAt: '2026-05-08T19:00:00Z',
  status: 'scheduled',
  capacity: 2,
  registrationClosesAt: '2026-05-08T15:00:00Z',
  supervisorUserId: null,
  supervisor: null,
  registeredAt: null,
  withdrawnAt: null,
  registeredCount: 2,
  creditedHours: 0,
};
const avery = {
  userId: 'a',
  name: 'Avery',
  source: 'roster',
  outcome: null,
  note: null,
  attendanceId: null,
  checkedInAt: null,
  checkedOutAt: null,
};
const blair = { ...avery, userId: 'b', name: 'Blair' };
const roll = {
  version: 'v1',
  participants: [avery, blair],
  eligible: [{ id: 'c', name: 'Casey' }],
  impactNotes: null,
  held: false,
  history: [],
};

function mockRoll(sheet: object = roll) {
  const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(sheet));
  vi.stubGlobal('fetch', request);
  return request;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function volunteer(name: string) {
  return within(screen.getByRole('group', { name }));
}

function change(element: HTMLElement, value: string) {
  fireEvent.change(element, { target: { value } });
}

it('marks only unmarked volunteers and saves only edits while a session is in progress', async () => {
  const request = mockRoll({ ...roll, participants: [avery, { ...blair, outcome: 'excused' }] });
  const onSaved = vi.fn();
  renderDashboard(<RollCall session={session} ended={false} onSaved={onSaved} />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading attendance');
  fireEvent.click(await screen.findByText('Mark all present'));
  expect(screen.getByText('1 of 2 present')).toBeVisible();
  expect(volunteer('Blair').getByText('Excused')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Mark all present')).toBeDisabled();
  expect(screen.queryByText('Save and approve hours')).not.toBeInTheDocument();
  fireEvent.click(volunteer('Avery').getByText('Present'));
  expect(screen.getByText(/1 unmarked/)).toBeVisible();
  fireEvent.click(volunteer('Avery').getByText('Absent'));
  fireEvent.click(volunteer('Avery').getByText('Attendance note'));
  change(volunteer('Avery').getByLabelText('Note'), 'Sick');
  fireEvent.click(screen.getByText('Save attendance'));
  await screen.findByText('Attendance saved.');
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[1]?.[0]).toBe('/api/outreach/2/roll');
  const put = request.mock.calls[1]?.[1];
  expect(put?.method).toBe('PUT');
  expect(JSON.parse(String(put?.body))).toEqual({
    marks: [{ userId: 'a', outcome: 'absent', note: 'Sick' }],
    approve: false,
    version: 'v1',
    reason: '',
  });
  expect(onSaved).toHaveBeenCalledOnce();
  fireEvent.click(volunteer('Avery').getByText('Excused'));
  expect(screen.queryByText('Attendance saved.')).not.toBeInTheDocument();
});

it('approves default and adjusted hours for present volunteers including a substitute', async () => {
  const request = mockRoll({ ...roll, participants: [avery, { ...blair, outcome: 'absent' }] });
  renderDashboard(<RollCall session={session} ended onSaved={vi.fn()} />);
  expect(await screen.findByText('Save and approve hours')).toBeDisabled();
  function add() {
    change(screen.getByLabelText('Substitute student'), 'c');
    fireEvent.click(screen.getByText('Add substitute'));
  }
  add();
  expect(screen.queryByLabelText('Substitute student')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Remove substitute'));
  expect(screen.getByText('Add substitute')).toBeDisabled();
  add();
  fireEvent.click(screen.getByText('Mark all present'));
  expect(screen.getByText('2 of 3 present')).toBeVisible();
  const casey = volunteer('Casey');
  fireEvent.click(casey.getByText('Times and note'));
  const start = '2026-05-08T17:15';
  const end = '2026-05-08T18:30';
  change(casey.getByLabelText('Actual start (local)'), start);
  change(casey.getByLabelText('Actual end (local)'), end);
  expect(screen.getByText('Save attendance')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Session held'));
  change(screen.getByLabelText('Impact notes'), 'Built a robot');
  fireEvent.click(screen.getByText('Save and approve hours'));
  await screen.findByText('Attendance saved.');
  expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toEqual({
    marks: [
      {
        userId: 'a',
        outcome: 'present',
        note: null,
        checkedInAt: session.startsAt,
        checkedOutAt: session.endsAt,
      },
      {
        userId: 'c',
        outcome: 'present',
        note: null,
        substitute: true,
        checkedInAt: new Date(start).toISOString(),
        checkedOutAt: new Date(end).toISOString(),
      },
    ],
    approve: true,
    version: 'v1',
    reason: '',
    held: true,
    impactNotes: 'Built a robot',
  });
});

it('warns before reversing credit and clearing notes, then shows the refreshed audit trail', async () => {
  const approved = {
    ...avery,
    attendanceId: 42,
    outcome: 'present',
    checkedInAt: session.startsAt,
    checkedOutAt: session.endsAt,
  };
  const request = mockRoll({
    ...roll,
    version: 'v2',
    participants: [{ ...avery, outcome: 'absent' }],
    history: [
      {
        userId: 'a',
        before: approved,
        after: { outcome: 'absent' },
        reason: 'Wrong date',
        actorName: 'Coach',
        createdAt: session.endsAt,
      },
    ],
  }).mockResolvedValueOnce(
    Response.json({ ...roll, participants: [approved], held: true, impactNotes: 'Robot demo' }),
  );
  renderDashboard(<RollCall session={session} ended onSaved={vi.fn()} />);
  fireEvent.click(await screen.findByText('Absent'));
  expect(screen.getByRole('alert')).toHaveTextContent('reverse approved hours for Avery');
  fireEvent.click(screen.getByLabelText('Session held'));
  expect(screen.getByText(/clear impact notes/)).toBeVisible();
  change(screen.getByLabelText('Reason for changes'), 'Wrong date');
  fireEvent.click(screen.getByText('Save attendance'));
  fireEvent.click(await screen.findByText('Attendance history'));
  expect(screen.getByText('Avery · present → absent')).toBeVisible();
  expect(screen.getByText(/Coach · Wrong date/)).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toMatchObject({
    reason: 'Wrong date',
    held: false,
    impactNotes: null,
    marks: [{ userId: 'a', outcome: 'absent' }],
  });
});

it('preserves unsaved marks when another staff member has edited the roll', async () => {
  mockRoll()
    .mockResolvedValueOnce(Response.json(roll))
    .mockResolvedValueOnce(Response.json({ message: 'Roster changed' }, { status: 409 }));
  const onSaved = vi.fn();
  renderDashboard(<RollCall session={session} ended onSaved={onSaved} />);
  fireEvent.click(await screen.findByText('Mark all present'));
  fireEvent.click(screen.getByText('Save attendance'));
  expect(await screen.findByText('Roster changed')).toBeVisible();
  expect(screen.getByText('2 of 2 present')).toBeVisible();
  expect(screen.getByText('Save attendance')).toBeEnabled();
  expect(onSaved).not.toHaveBeenCalled();
});

it('shows the load error without offering an empty roll for editing', async () => {
  mockRoll().mockRejectedValueOnce(new Error('Offline'));
  renderDashboard(<RollCall session={session} ended onSaved={vi.fn()} />);
  expect(await screen.findByText('Offline')).toBeVisible();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.queryByText('Save attendance')).not.toBeInTheDocument();
});

const data: ProgramsView = {
  programs: [
    {
      id: 3,
      name: 'FLL club',
      type: 'mentorship',
      partnerName: 'School',
      firstProgram: 'FLL',
      teamNumber: '39',
      description: null,
      location: session.location,
      leadUserId: null,
      allowSwaps: true,
      status: 'active',
      peopleReached: 18,
    },
  ],
  memberships: [],
  students: [],
  season: null,
  marks: [1, 2].map((eventId) => ({ ...avery, eventId, creditedHours: 0 })),
};

it('shows staffing only for upcoming scheduled dates and waits for the first start', () => {
  const request = mockRoll();
  renderDashboard(
    <ProgramAttendance
      programId={3}
      sessions={[
        { ...session, registeredCount: 1 },
        { ...session, id: 3, status: 'cancelled', registeredCount: 0 },
      ]}
      data={data}
      now={session.registrationClosesAt}
      refresh={vi.fn()}
    />,
  );
  expect(screen.getByText(/Attendance opens/)).toBeVisible();
  fireEvent.click(screen.getByText(/Upcoming staffing/));
  expect(screen.getByText('1 open spots')).toBeVisible();
  expect(screen.getByText(/1 of 2 registered · No supervisor assigned/)).toBeVisible();
  expect(request).not.toHaveBeenCalled();
});

it('opens the latest outstanding roll, reviews the oldest and saves to that date only', async () => {
  const request = mockRoll();
  const refresh = vi.fn();
  const previous = {
    ...session,
    id: 1,
    startsAt: '2026-05-01T17:00:00Z',
    endsAt: '2026-05-01T19:00:00Z',
  };
  renderDashboard(
    <ProgramAttendance
      programId={3}
      sessions={[session, previous]}
      data={data}
      now={session.startsAt}
      refresh={refresh}
    />,
  );
  expect(await screen.findByText('Attendance needed for 2 sessions')).toBeVisible();
  expect(screen.getByText('18 people reached')).toBeVisible();
  const selector = screen.getByLabelText(/Session to review/);
  expect(selector).toHaveValue('2');
  fireEvent.click(screen.getByText('Review oldest'));
  expect(selector).toHaveFocus();
  expect(selector).toHaveValue('1');
  fireEvent.click(await screen.findByText('Mark all present'));
  fireEvent.click(screen.getByText('Save attendance'));
  await screen.findByText('Attendance saved.');
  expect(refresh).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(
    '/api/outreach/1/roll',
    expect.objectContaining({ method: 'PUT' }),
  );
  expect(selector).toHaveValue('1');
  change(selector, '2');
  expect(await screen.findByText('0 of 2 present')).toBeVisible();
  expect(screen.queryByText('Save and approve hours')).not.toBeInTheDocument();
});

it('keeps roll drafts on focus and reports a failed read separately after saving', async () => {
  const request = mockRoll()
    .mockResolvedValueOnce(Response.json(roll))
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockRejectedValueOnce(new Error('Offline'));
  const onSaved = vi.fn();
  renderDashboard(<RollCall session={session} ended onSaved={onSaved} />);
  fireEvent.click(await screen.findByText('Mark all present'));
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    focusManager.setFocused(undefined);
  });
  expect(request).toHaveBeenCalledOnce();
  expect(screen.getByText('2 of 2 present')).toBeVisible();
  fireEvent.click(screen.getByText('Save attendance'));
  expect(await screen.findByText(/Attendance saved, but/)).toBeVisible();
  expect(onSaved).toHaveBeenCalledOnce();
  expect(screen.queryByText('Save attendance')).toBeNull();
  fireEvent.click(screen.getByText('Retry roll'));
  expect(await screen.findByText('Save attendance')).toBeVisible();
  expect(request.mock.calls.filter(([, options]) => options?.method === 'PUT')).toHaveLength(1);
});

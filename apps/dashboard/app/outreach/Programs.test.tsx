import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { OutreachOpportunity, OutreachView } from '@/lib/outreach';
import type { Program, ProgramsView } from '@/lib/programs';
import { renderDashboard } from '@/src/render-dashboard';
import { Programs } from './Programs';

const refresh = vi.fn();
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push }) }));

const club: Program = {
  id: 1,
  name: 'Robot club',
  description: 'Weekly build practice',
  type: 'mentorship',
  partnerName: 'Oak School',
  location: 'Gym',
  firstProgram: 'FTC',
  teamNumber: '123',
  leadUserId: 'lead',
  allowSwaps: true,
  status: 'active',
  peopleReached: 25,
};
const data: ProgramsView = {
  programs: [club, { ...club, id: 2, name: 'Chess club', status: 'paused' }],
  marks: [],
  students: [],
  memberships: [],
  season: null,
};
function session(id: number, day: string): OutreachOpportunity {
  return {
    id,
    seasonId: 1,
    seasonName: 'Fall',
    name: club.name,
    description: null,
    programId: club.id,
    location: club.location,
    startsAt: `2026-09-${day}T19:00:00Z`,
    endsAt: `2026-09-${day}T20:00:00Z`,
    registrationClosesAt: `2026-09-${day}T18:00:00Z`,
    status: 'scheduled',
    capacity: 3,
    supervisorUserId: null,
    supervisor: null,
    registeredAt: null,
    withdrawnAt: null,
    registeredCount: 0,
    creditedHours: 0,
  };
}

function Directory({
  canManage = true,
  id = null,
  attendance = false,
  error = false,
}: {
  canManage?: boolean;
  id?: number | null;
  attendance?: boolean;
  error?: boolean;
}) {
  const view: OutreachView = {
    seasonId: 1,
    canManage,
    canRegister: !canManage,
    supervisors: [{ id: 'lead', name: 'Alex' }],
    swaps: [],
    opportunities: [
      session(4, '23'),
      session(1, '02'),
      { ...session(3, '16'), registeredCount: 2 },
      session(2, '09'),
      { ...session(5, '12'), status: 'cancelled' },
      { ...session(6, '03'), programId: null },
    ],
  };
  return (
    <Programs
      view={view}
      key={id}
      programId={id}
      initialTab={attendance ? 'Attendance' : 'Schedule'}
      result={error ? { error: 'unavailable' } : { data }}
      now="2026-09-10T16:00:00Z"
    />
  );
}

const request = vi.fn();
beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
  vi.stubGlobal('fetch', request.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('retries through the route and never fetches the directory in the browser', () => {
  const page = renderDashboard(<Directory error />);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(refresh).toHaveBeenCalledOnce();
  page.rerender(<Directory id={999} />);
  expect(screen.getByText('Outreach programs')).toBeVisible();
  expect(request).not.toHaveBeenCalled();
});

it('shows volunteers the earliest scheduled session and hides staff actions', async () => {
  const page = renderDashboard(<Directory canManage={false} />);
  expect(await screen.findByText(/Next · Sep 16/)).toBeVisible();
  expect(screen.getByText('1 open spot')).toBeVisible();
  expect(screen.getByText('paused')).toBeVisible();
  expect(screen.getByText('No upcoming sessions')).toBeVisible();
  expect(screen.queryByRole('button', { name: /New program|Take attendance/ })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Season impact' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: club.name }));
  expect(push).toHaveBeenCalledWith('/outreach?tab=programs&programId=1');
  page.rerender(<Directory canManage={false} id={1} />);
  expect(screen.getByText('Upcoming sessions')).toBeVisible();
  expect(screen.queryByRole('tablist')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Edit program' })).toBeNull();
});

it('opens pending attendance directly and restores Schedule when reopening by name', async () => {
  request.mockResolvedValueOnce(Response.json({ message: 'Roll unavailable' }, { status: 503 }));
  const page = renderDashboard(<Directory />);
  fireEvent.click(await screen.findByRole('button', { name: 'Take attendance · 2 pending' }));
  expect(push).toHaveBeenCalledWith('/outreach?tab=programs&programId=1&detail=attendance');
  page.rerender(<Directory id={1} attendance />);
  expect(screen.getByRole('tab', { name: 'Attendance' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Attendance needed for 2 sessions')).toBeVisible();
  expect(await screen.findByText('Roll unavailable')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'All programs' }));
  expect(push).toHaveBeenCalledWith('/outreach?tab=programs');
  page.rerender(<Directory />);
  fireEvent.click(screen.getByRole('button', { name: club.name }));
  page.rerender(<Directory id={1} />);
  expect(screen.getByRole('tab', { name: 'Schedule' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Program lead · Alex')).toBeVisible();
  expect(screen.getByText('FTC 123')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Edit program' }));
  expect(screen.getByLabelText('Program name')).toHaveValue(club.name);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('Weekly build practice')).toBeVisible();
});

it('navigates directly to a newly created program with one write', async () => {
  request.mockResolvedValueOnce(Response.json({ id: club.id }));
  const page = renderDashboard(<Directory />);
  fireEvent.click(await screen.findByRole('button', { name: 'New program' }));
  for (const [label, value] of Object.entries({
    'Program name': club.name,
    Partner: club.partnerName,
    Location: club.location,
  })) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Save program' }));
  await screen.findByRole('button', { name: 'New program' });
  expect(push).toHaveBeenCalledWith('/outreach?tab=programs&programId=1');
  page.rerender(<Directory id={1} />);
  expect(await screen.findByRole('heading', { name: club.name })).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Schedule' })).toHaveAttribute('aria-selected', 'true');
  expect(refresh).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledOnce();
});

it('preserves the Roster tab through an edit, failed server refresh and retry', async () => {
  request.mockResolvedValueOnce(Response.json({ id: 1 }));
  const page = renderDashboard(<Directory id={1} />);
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Roster' }), { button: 0 });
  fireEvent.click(screen.getByRole('button', { name: 'Edit program' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save program' }));
  await screen.findByRole('button', { name: 'Edit program' });
  expect(refresh).toHaveBeenCalledOnce();
  expect(push).not.toHaveBeenCalled();
  page.rerender(<Directory id={1} error />);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  page.rerender(<Directory id={1} />);
  expect(screen.getByRole('tab', { name: 'Roster' })).toHaveAttribute('aria-selected', 'true');
  expect(request).toHaveBeenCalledOnce();
});

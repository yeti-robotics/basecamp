import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { OutreachOpportunity, OutreachView } from '@/lib/outreach';
import type { Program, ProgramsView } from '@/lib/programs';
import { Programs } from './Programs';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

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

function Directory({ canManage = true }: { canManage?: boolean }) {
  const [id, select] = useState<number | null>(null);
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
  return <Programs view={view} programId={id} select={select} now="2026-09-10T16:00:00Z" />;
}

const request = vi.fn();
beforeEach(() => {
  refresh.mockReset();
  vi.stubGlobal('fetch', request.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('recovers from a failed initial load and a failed retry', async () => {
  request
    .mockResolvedValueOnce(Response.json({ message: 'Unavailable' }, { status: 503 }))
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(Response.json({ ...data, programs: [] }));
  render(<Directory />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading programs');
  expect(await screen.findByText('Unavailable')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText(/Could not refresh programs/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('No programs yet.')).toBeVisible();
});

it('shows volunteers the earliest scheduled session and hides staff actions', async () => {
  request.mockResolvedValueOnce(Response.json(data));
  render(<Directory canManage={false} />);
  expect(await screen.findByText(/Next · Sep 16/)).toBeVisible();
  expect(screen.getByText('1 open spot')).toBeVisible();
  expect(screen.getByText('paused')).toBeVisible();
  expect(screen.getByText('No upcoming sessions')).toBeVisible();
  expect(screen.queryByRole('button', { name: /New program|Take attendance/ })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Season impact' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: club.name }));
  expect(screen.getByText('Upcoming sessions')).toBeVisible();
  expect(screen.queryByRole('tablist')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Edit program' })).toBeNull();
});

it('opens pending attendance directly and restores Schedule when reopening by name', async () => {
  request
    .mockResolvedValueOnce(Response.json(data))
    .mockResolvedValueOnce(Response.json({ message: 'Roll unavailable' }, { status: 503 }));
  render(<Directory />);
  fireEvent.click(await screen.findByRole('button', { name: 'Take attendance · 2 pending' }));
  expect(screen.getByRole('tab', { name: 'Attendance' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Attendance needed for 2 sessions')).toBeVisible();
  expect(await screen.findByText('Roll unavailable')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'All programs' }));
  fireEvent.click(screen.getByRole('button', { name: club.name }));
  expect(screen.getByRole('tab', { name: 'Schedule' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Program lead · Alex')).toBeVisible();
  expect(screen.getByText('FTC 123')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Edit program' }));
  expect(screen.getByLabelText('Program name')).toHaveValue(club.name);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('Weekly build practice')).toBeVisible();
});

it('opens a newly created program after refreshing the directory', async () => {
  request
    .mockResolvedValueOnce(Response.json({ ...data, programs: [] }))
    .mockResolvedValueOnce(Response.json({ id: club.id }))
    .mockResolvedValueOnce(Response.json(data));
  render(<Directory />);
  fireEvent.click(await screen.findByRole('button', { name: 'New program' }));
  for (const [label, value] of Object.entries({
    'Program name': club.name,
    Partner: club.partnerName,
    Location: club.location,
  })) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Save program' }));
  expect(await screen.findByRole('heading', { name: club.name })).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Schedule' })).toHaveAttribute('aria-selected', 'true');
  expect(refresh).toHaveBeenCalledOnce();
});

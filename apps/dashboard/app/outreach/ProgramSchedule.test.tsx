import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { OutreachOpportunity, OutreachView } from '@/lib/outreach';
import type { Program, ProgramsView } from '@/lib/programs';
import { renderDashboard } from '@/src/render-dashboard';
import { ProgramForm, Roster } from './ProgramForms';
import { ProgramSchedule } from './ProgramSchedule';

const program: Program = {
  id: 5,
  name: 'Robotics club',
  description: null,
  type: 'school',
  peopleReached: 25,
  partnerName: 'Lincoln School',
  firstProgram: null,
  teamNumber: null,
  leadUserId: 'mentor',
  allowSwaps: true,
  location: 'Library',
  status: 'active',
};
const season = { id: 1, startsOn: '2026-01-01', endsOn: '2026-12-31' };
const now = '2026-03-01T12:00:00Z';
const view: OutreachView = {
  seasonId: season.id,
  canManage: true,
  canRegister: false,
  opportunities: [],
  supervisors: [{ id: 'mentor', name: 'Morgan' }],
  swaps: [],
};
function session(id: number, day: string): OutreachOpportunity {
  return {
    id,
    programId: program.id,
    scheduleId: 3,
    seasonId: season.id,
    seasonName: '2026',
    name: program.name,
    description: null,
    location: program.location,
    startsAt: `${day}T19:00:00Z`,
    endsAt: `${day}T21:00:00Z`,
    registrationClosesAt: `${day}T18:30:00Z`,
    status: 'scheduled',
    capacity: 4,
    supervisorUserId: null,
    supervisor: null,
    registeredAt: null,
    withdrawnAt: null,
    registeredCount: 1,
    creditedHours: 0,
  };
}

const request = vi.fn();
const refresh = vi.fn().mockResolvedValue(undefined);
const schedule = { program, season, now, view, refresh };
const dates = ['2026-03-09', '2026-04-06'];

beforeEach(() => {
  refresh.mockClear();
  request.mockReset().mockResolvedValue({ ok: true, json: async () => ({ dates, id: 9 }) });
  vi.stubGlobal('fetch', request);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function change(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
function submitted(path: string, method = 'POST') {
  expect(request).toHaveBeenLastCalledWith(
    `/api/outreach/programs${path}`,
    expect.objectContaining({ method }),
  );
  return JSON.parse(request.mock.lastCall?.[1].body);
}

it('previews a biweekly schedule with a break and requires a new preview after changes', async () => {
  renderDashboard(<ProgramSchedule {...schedule} sessions={[]} />);
  click('Add schedule');
  change(/Repeats/, 'biweekly');
  change('Starts on', '2026-03-09');
  change('Ends on', '2026-04-06');
  fireEvent.click(screen.getByLabelText('Monday'));
  click('Add break');
  change('Break name', 'Spring break');
  change('Break starts', '2026-03-23');
  change('Break ends', '2026-03-27');
  click('Preview dates');
  const preview = await screen.findByRole('status');
  expect(preview).toHaveTextContent('2 sessions');
  for (const date of dates) expect(preview).toHaveTextContent(date);
  const body = submitted('/5/schedules/preview');
  expect(body).toEqual({
    startsOn: '2026-03-09',
    endsOn: '2026-04-06',
    intervalWeeks: 2,
    days: [1],
    startsAt: '15:00',
    endsAt: '17:00',
    location: 'Library',
    capacity: 4,
    leadMinutes: 0,
    supervisorUserId: 'mentor',
    breaks: [{ name: 'Spring break', startsOn: '2026-03-23', endsOn: '2026-03-27' }],
  });
  expect(refresh).not.toHaveBeenCalled();
  change('Capacity', '6');
  expect(screen.queryByRole('status')).toBeNull();
  click('Preview dates');
  fireEvent.click(await screen.findByRole('button', { name: 'Publish schedule' }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(submitted('/5/schedules')).toEqual({ ...body, capacity: 6 });
  expect(screen.getByRole('button', { name: 'Add schedule' })).toBeEnabled();
});

it('uses just the selected weekday and date for a one-off session', async () => {
  request.mockResolvedValueOnce({ ok: true, json: async () => ({ dates: ['2026-03-08'] }) });
  renderDashboard(<ProgramSchedule {...schedule} sessions={[]} />);
  click('Add schedule');
  click('Add break');
  click('Remove break');
  expect(screen.queryByLabelText('Break name')).toBeNull();
  change(/Repeats/, 'once');
  expect(screen.queryByLabelText('Ends on')).toBeNull();
  change('Starts on', '2026-03-08');
  change('Supervising mentor', '');
  click('Preview dates');
  expect(await screen.findByRole('status')).toHaveTextContent('1 session');
  expect(submitted('/5/schedules/preview')).toMatchObject({
    startsOn: '2026-03-08',
    endsOn: '2026-03-08',
    days: [0],
    intervalWeeks: 1,
    breaks: [],
    supervisorUserId: null,
  });
  click('Close');
  expect(refresh).not.toHaveBeenCalled();
});

it('reschedules only the chosen session with Eastern wall times and the original signup cutoff', async () => {
  renderDashboard(<ProgramSchedule {...schedule} sessions={[session(8, '2026-03-09')]} />);
  click('Manage session');
  expect(screen.getByLabelText('Starts on')).toHaveValue('2026-03-09');
  change('Starts on', '2026-03-10');
  click('Save changes');
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(submitted('/5/sessions/8')).toEqual({
    date: '2026-03-10',
    scope: 'one',
    cancel: false,
    startsAt: '15:00',
    endsAt: '17:00',
    leadMinutes: 30,
    capacity: 4,
    location: 'Library',
    supervisorUserId: null,
  });
});

const series = [
  session(1, '2026-03-02'),
  session(2, '2026-03-09'),
  { ...session(3, '2026-03-16'), isScheduleOverride: true, registeredCount: 3 },
  session(4, '2026-03-23'),
  { ...session(5, '2026-03-30'), status: 'cancelled' as const },
  { ...session(6, '2026-04-06'), scheduleId: 9 },
];
it('excludes other series, cancelled dates and overrides from a series edit', async () => {
  renderDashboard(<ProgramSchedule {...schedule} sessions={series} />);
  fireEvent.click(screen.getAllByRole('button', { name: 'Manage session' })[1]!);
  expect(screen.getByText('1 session · 1 registration')).toBeVisible();
  change(/Apply to/, 'following');
  expect(screen.getByText(/2 sessions · 2 registrations/)).toBeVisible();
  change(/Apply to/, 'all');
  expect(screen.getByText(/3 sessions · 3 registrations/)).toBeVisible();
  expect(screen.queryByLabelText('Starts on')).toBeNull();
  change('Location', 'Gym');
  click('Save changes');
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  const body = submitted('/5/sessions/2');
  expect(body).toMatchObject({ scope: 'all', cancel: false, location: 'Gym' });
  expect(body).not.toHaveProperty('date');
});

it('counts overrides in cancellation confirmation and waits for consent', async () => {
  renderDashboard(<ProgramSchedule {...schedule} sessions={series} />);
  fireEvent.click(screen.getAllByRole('button', { name: 'Manage session' })[1]!);
  change(/Apply to/, 'following');
  click('Cancel sessions');
  expect(
    screen.getByRole('alertdialog', { name: 'Cancel 3 sessions · 5 registrations?' }),
  ).toBeVisible();
  click('Go back');
  expect(request).not.toHaveBeenCalled();
  click('Cancel sessions');
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel sessions' }),
  );
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(submitted('/5/sessions/2')).toEqual({ scope: 'following', cancel: true });
});

it('creates a mentorship with one reach total and retains input on failure', async () => {
  request.mockResolvedValueOnce({
    ok: false,
    json: async () => ({ message: 'Choose a different name' }),
  });
  renderDashboard(<ProgramForm supervisors={view.supervisors} saved={refresh} close={vi.fn()} />);
  change('Program name', 'Mentorship');
  change(/Program type/, 'mentorship');
  change('Partner', 'Lincoln School');
  change('Location', 'Gym');
  change(/FIRST program/, 'FTC');
  change('Team number', '123');
  change(/Unique people reached/, '18');
  const allowSwaps = screen.getByRole('checkbox', { name: 'Allow volunteer swaps' });
  expect(allowSwaps).toBeChecked();
  fireEvent.click(allowSwaps);
  click('Save program');
  expect(await screen.findByText('Choose a different name')).toBeVisible();
  expect(refresh).not.toHaveBeenCalled();
  expect(allowSwaps).not.toBeChecked();
  change('Program name', 'FTC mentorship');
  click('Save program');
  await waitFor(() => expect(refresh).toHaveBeenCalledWith(9));
  expect(submitted('')).toMatchObject({
    name: 'FTC mentorship',
    type: 'mentorship',
    firstProgram: 'FTC',
    teamNumber: '123',
    peopleReached: 18,
    leadUserId: null,
    allowSwaps: false,
  });
});

it('explains the swap restriction while keeping available dates open for signup', () => {
  const upcoming = session(8, '2026-03-09');
  renderDashboard(
    <ProgramSchedule
      {...schedule}
      program={{ ...program, allowSwaps: false }}
      view={{ ...view, canManage: false, canRegister: true }}
      sessions={[{ ...upcoming, registeredAt: now }, { ...session(9, '2026-03-16') }]}
    />,
  );
  expect(screen.getByText('Volunteer swaps are disabled for this program.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Request swap' })).toBeNull();
  expect(screen.getByRole('checkbox')).toBeEnabled();
});

it('distinguishes unknown reach from zero when editing a program', async () => {
  renderDashboard(
    <ProgramForm
      program={program}
      supervisors={view.supervisors}
      saved={refresh}
      close={vi.fn()}
    />,
  );
  expect(screen.getByLabelText(/Unique people reached/)).toHaveValue(25);
  change(/Unique people reached/, '');
  change(/Status/, 'paused');
  click('Save program');
  await waitFor(() => expect(refresh).toHaveBeenCalledWith(program.id));
  expect(submitted('/5', 'PUT')).toMatchObject({
    peopleReached: null,
    status: 'paused',
    firstProgram: null,
    teamNumber: null,
  });
  change(/Unique people reached/, '0');
  click('Save program');
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(submitted('/5', 'PUT')).toMatchObject({ peopleReached: 0 });
});

it('adds a substitute through season end and only allows ending active members of this roster', async () => {
  const member = {
    id: 7,
    userId: 'a',
    name: 'Avery',
    role: 'regular' as const,
    programId: 5,
    startsOn: season.startsOn,
    endsOn: season.endsOn,
    endedAt: null,
  };
  const data: ProgramsView = {
    programs: [program],
    season,
    marks: [],
    students: [{ id: 'b', name: 'Blair' }],
    memberships: [
      member,
      { ...member, id: 8, name: 'Casey', endedAt: now },
      { ...member, id: 9, name: 'Dana', programId: 6 },
    ],
  };
  renderDashboard(<Roster program={program} data={data} refresh={refresh} today="2026-03-01" />);
  expect(screen.queryByText('Dana')).toBeNull();
  expect(screen.getByText('Ended')).toBeVisible();
  change('Student', 'b');
  change(/Role/, 'substitute');
  click('Add to roster');
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(submitted('/5/roster')).toEqual({
    userId: 'b',
    role: 'substitute',
    startsOn: '2026-03-01',
    endsOn: season.endsOn,
  });
  expect(screen.getByLabelText('Student')).toHaveValue('');
  click('End membership');
  expect(screen.getByRole('alertdialog', { name: /Avery/ })).toHaveAccessibleDescription(
    /Existing signups remain/,
  );
  click('Go back');
  expect(request).toHaveBeenCalledTimes(1);
  click('End membership');
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', { name: 'End membership' }),
  );
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(request).toHaveBeenLastCalledWith(
    '/api/outreach/programs/5/roster/7/end',
    expect.objectContaining({ method: 'POST' }),
  );
});

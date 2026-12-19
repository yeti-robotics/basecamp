import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, type Mock, vi } from 'vitest';
import { teamTimeToIso } from '@/lib/dates';
import { TEAM_TIME_ZONE } from '@/lib/team-time-zone';
import { renderDashboard } from '@/src/render-dashboard';
import { EventsList } from '../app/EventsList';
import type { TeamEvent } from '../lib/events';
import type { Season } from '../lib/seasons';

const mockRefresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }));

const now = '2026-11-07T17:00:00.000Z';
const seasons: Season[] = [
  { id: 1, name: '2025–26', startsOn: '2025-05-15', endsOn: '2026-05-14', period: 'past' },
  { id: 2, name: '2026–27', startsOn: '2026-05-15', endsOn: '2027-05-14', period: 'current' },
];

function teamEvent(overrides: Partial<TeamEvent>): TeamEvent {
  return {
    id: 1,
    seasonId: 2,
    seasonName: '2026–27',
    name: 'Weekly build meeting',
    description: null,
    location: 'Robotics lab',
    startsAt: '2026-11-10T21:30:00.000Z',
    endsAt: '2026-11-11T00:00:00.000Z',
    eventType: 'meeting',
    hourCategory: 'meeting',
    status: 'scheduled',
    ...overrides,
  };
}

const upcoming = teamEvent({
  id: 1,
  name: 'STEM night',
  description: 'Robot demo for kids.',
  location: 'Main Street Library',
  eventType: 'outreach',
  hourCategory: 'outreach',
});
const past = teamEvent({
  id: 2,
  name: 'Kickoff meeting',
  startsAt: '2026-11-03T21:30:00.000Z',
  endsAt: '2026-11-04T00:00:00.000Z',
});
const cancelled = teamEvent({
  id: 3,
  name: 'Parent info night',
  eventType: 'other',
  hourCategory: 'none',
  status: 'cancelled',
});

async function chooseSelect(label: string, option: string) {
  const trigger = screen.getByRole('combobox', { name: label });
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function card(name: string) {
  const title = screen.getByText(name);
  const element = title.closest('[data-slot="card"]');
  if (!(element instanceof HTMLElement)) throw new Error(`No card for ${name}`);
  return within(element);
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

afterEach(() => {
  vi.restoreAllMocks();
});

it('shows members upcoming events separately from past and cancelled ones, without controls', () => {
  renderDashboard(
    <EventsList
      events={[past, cancelled, upcoming]}
      canManage={false}
      seasons={seasons}
      now={now}
    />,
  );

  const upcomingSection = within(screen.getByRole('region', { name: 'Upcoming events' }));
  const previousSection = within(screen.getByRole('region', { name: 'Past and cancelled events' }));
  expect(upcomingSection.getByText('STEM night')).toBeInTheDocument();
  expect(upcomingSection.getByText('Outreach')).toBeInTheDocument();
  expect(upcomingSection.getByText('Outreach hours')).toBeInTheDocument();
  expect(upcomingSection.getByText('Robot demo for kids.')).toBeInTheDocument();
  expect(upcomingSection.getByText(/Tue, Nov 10, 2026 · 4:30 PM/)).toBeInTheDocument();
  expect(previousSection.getByText('Kickoff meeting')).toBeInTheDocument();
  expect(previousSection.getByText('Parent info night')).toBeInTheDocument();
  expect(previousSection.getByText('Cancelled')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('shows the empty state when there are no events', () => {
  renderDashboard(<EventsList events={[]} canManage={false} seasons={seasons} now={now} />);

  expect(screen.getByText('No events scheduled')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Upcoming events' })).not.toBeInTheDocument();
});

it('only offers to cancel scheduled events that have not started', () => {
  renderDashboard(
    <EventsList events={[upcoming, past, cancelled]} canManage seasons={seasons} now={now} />,
  );

  expect(card('STEM night').getByRole('button', { name: 'Cancel event' })).toBeInTheDocument();
  expect(card('Kickoff meeting').queryByRole('button', { name: 'Cancel event' })).toBeNull();
  expect(card('Parent info night').queryByRole('button', { name: 'Cancel event' })).toBeNull();
  expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(3);
});

it('asks admins to create a season before scheduling events', () => {
  renderDashboard(<EventsList events={[]} canManage seasons={[]} now={now} />);

  expect(screen.getByText('Create a season before scheduling an event.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add event' })).toBeDisabled();
});

it('creates an event in the current season through the same-origin API and refreshes', async () => {
  renderDashboard(<EventsList events={[]} canManage seasons={seasons} now={now} />);

  fireEvent.click(screen.getByRole('button', { name: 'Add event' }));
  expect(screen.getByRole('combobox', { name: 'Season' })).toHaveTextContent('2026–27');
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Saturday build' } });
  await chooseSelect('Type', 'Extra meeting');
  fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Robotics lab' } });
  enterDateTime('Start', '09:00');
  enterDateTime('End', '13:00');
  fireEvent.click(screen.getByRole('button', { name: 'Create event' }));

  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/events',
    expect.objectContaining({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  const request = (global.fetch as Mock).mock.calls[0]?.[1];
  if (!request) throw new Error('Expected a request to create the event');
  expect(JSON.parse(request.body)).toEqual({
    seasonId: 2,
    name: 'Saturday build',
    description: null,
    location: 'Robotics lab',
    timeZone: null,
    startsAt: todayAt('09:00'),
    endsAt: todayAt('13:00'),
    eventType: 'extra_meeting',
    hourCategory: 'meeting',
  });
  expect(screen.queryByRole('button', { name: 'Create event' })).not.toBeInTheDocument();
}, 20_000);

it('prefills the edit form and saves changes with PATCH', async () => {
  renderDashboard(<EventsList events={[upcoming]} canManage seasons={seasons} now={now} />);

  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.getByText('Edit event')).toBeInTheDocument();
  expect(screen.getByLabelText('Name')).toHaveValue('STEM night');
  expect(screen.getByRole('combobox', { name: 'Hour contribution' })).toHaveTextContent(
    'Outreach hours',
  );
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'STEM family night' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save event' }));

  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  const call = (global.fetch as Mock).mock.calls[0];
  if (!call) throw new Error('Expected a request to edit the event');
  const [url, request] = call;
  expect(url).toBe('/api/events/1');
  expect(request.method).toBe('PATCH');
  expect(JSON.parse(request.body)).toMatchObject({
    name: 'STEM family night',
    description: 'Robot demo for kids.',
    startsAt: upcoming.startsAt,
    endsAt: upcoming.endsAt,
  });
});

it('keeps the form open and shows the API message when saving fails', async () => {
  global.fetch = vi
    .fn()
    .mockResolvedValue(jsonResponse({ message: 'End time must be after start time' }, 400));
  renderDashboard(<EventsList events={[upcoming]} canManage seasons={seasons} now={now} />);

  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save event' }));

  expect(await screen.findByText('End time must be after start time')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save event' })).toBeEnabled();
  expect(mockRefresh).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByText('Edit event')).not.toBeInTheDocument();
});

it('falls back to a generic message when a failed save is not JSON', async () => {
  global.fetch = vi.fn().mockResolvedValue(new Response('<h1>Bad gateway</h1>', { status: 502 }));
  renderDashboard(<EventsList events={[upcoming]} canManage seasons={seasons} now={now} />);

  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save event' }));

  expect(await screen.findByText('The event could not be saved.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save event' })).toBeEnabled();
  expect(mockRefresh).not.toHaveBeenCalled();
});

it('shows a connection error when the save request fails', async () => {
  global.fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
  renderDashboard(<EventsList events={[upcoming]} canManage seasons={seasons} now={now} />);

  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save event' }));

  expect(
    await screen.findByText('The event could not be saved. Check your connection and try again.'),
  ).toBeInTheDocument();
});

it('cancels an event after confirmation and refreshes', async () => {
  renderDashboard(<EventsList events={[upcoming]} canManage seasons={seasons} now={now} />);

  fireEvent.click(screen.getByRole('button', { name: 'Cancel event' }));
  const dialog = screen.getByRole('alertdialog', { name: 'Cancel “STEM night”?' });
  expect(dialog).toHaveAccessibleDescription('It will remain visible as cancelled.');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel event' }));

  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(global.fetch).toHaveBeenCalledWith('/api/events/1/cancel', { method: 'POST' });
});

it('does nothing when the admin backs out of cancelling', async () => {
  renderDashboard(<EventsList events={[upcoming]} canManage seasons={seasons} now={now} />);

  const trigger = screen.getByRole('button', { name: 'Cancel event' });
  fireEvent.click(trigger);
  expect(screen.getByRole('button', { name: 'Go back' })).toHaveFocus();
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(trigger).toHaveFocus());

  expect(global.fetch).not.toHaveBeenCalled();
});

it('shows why an event could not be cancelled', async () => {
  global.fetch = vi.fn().mockResolvedValue(jsonResponse({}, 500));
  renderDashboard(<EventsList events={[upcoming]} canManage seasons={seasons} now={now} />);

  fireEvent.click(screen.getByRole('button', { name: 'Cancel event' }));
  const dialog = screen.getByRole('alertdialog', { name: 'Cancel “STEM night”?' });
  expect(dialog).toHaveAccessibleDescription('It will remain visible as cancelled.');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel event' }));

  expect(await screen.findByText('The event could not be cancelled.')).toBeInTheDocument();
  expect(mockRefresh).not.toHaveBeenCalled();
});

it('offers removal only for scheduled meetings and keeps a rejected meeting visible', async () => {
  const extra = teamEvent({ id: 4, eventType: 'extra_meeting' });
  renderDashboard(
    <EventsList
      events={[extra, past, upcoming, { ...cancelled, eventType: 'meeting' }]}
      canManage
      seasons={seasons}
      now={now}
    />,
  );
  expect(screen.getAllByRole('button', { name: 'Added by mistake?' })).toHaveLength(2);
  const trigger = card(extra.name).getByRole('button', { name: 'Added by mistake?' });
  fireEvent.click(trigger);
  const dialog = screen.getByRole('alertdialog');
  expect(dialog).toHaveTextContent('Cancel event');
  expect(dialog).toHaveTextContent('Removal is permanent');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Go back' }));
  expect(fetch).not.toHaveBeenCalled();
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({ message: 'Meeting has linked records.' }, { status: 409 }),
  );
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: 'Remove meeting' }));
  expect(await card(extra.name).findByRole('alert')).toHaveTextContent(
    'Meeting has linked records.',
  );
  expect(fetch).toHaveBeenCalledWith('/api/events/4', { method: 'DELETE' });
  expect(mockRefresh).not.toHaveBeenCalled();
});

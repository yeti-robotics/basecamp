import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { getSession } from '../../lib/auth';
import { getEvents } from '../../lib/events';
import { getMemberProfile } from '../../lib/roster';
import EventsPage from './page';

// Mock backend requests so tests do not require a real API or database.
vi.mock('../../lib/auth', () => ({ getSession: vi.fn() }));
vi.mock('../../lib/events', () => ({ getEvents: vi.fn() }));
vi.mock('../../lib/roster', () => ({ getMemberProfile: vi.fn() }));
vi.mock('next/headers', () => ({ headers: vi.fn() }));

vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
  useRouter: () => ({ refresh: vi.fn() }),
}));

const session = {
  user: { id: 'user-1', name: 'Ada', email: 'ada@example.com' },
  session: { id: 'session-1', expiresAt: '2026-12-01T00:00:00.000Z' },
};

const event = {
  id: 7,
  seasonId: 2,
  seasonName: '2026–27',
  name: 'Weekly build meeting',
  description: null,
  location: 'Robotics lab',
  startsAt: '2099-11-10T21:30:00.000Z',
  endsAt: '2099-11-11T00:00:00.000Z',
  eventType: 'meeting',
  hourCategory: 'meeting',
  status: 'scheduled',
};

const seasonView = {
  seasons: [
    {
      id: 2,
      name: '2026–27',
      startsOn: '2026-05-15',
      endsOn: '2027-05-14',
      period: 'current',
    },
  ],
  currentSeasonId: 2,
  canManage: true,
  canManageAttendance: true,
  canBootstrap: false,
  canView: true,
  suggestedDates: {
    startsOn: '2027-05-15',
    endsOn: '2028-05-14',
  },
};

const originalFetch = globalThis.fetch;
const fetchApi = vi.fn();

function loadEventsPage(date?: string | string[]) {
  return EventsPage({ searchParams: Promise.resolve({ date }) });
}

// Reset mock data before each test to keep tests independent.
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(headers).mockResolvedValue(new Headers({ cookie: 'session=user-1' }));
  globalThis.fetch = fetchApi;
  fetchApi.mockReset();
  fetchApi.mockResolvedValue({ status: 200, ok: true, json: async () => seasonView });
  vi.spyOn(console, 'error').mockImplementation(() => {});

  (getSession as Mock).mockResolvedValue(session);

  (getMemberProfile as Mock).mockResolvedValue({
    name: 'Ada',
    preferredName: 'Ada Lovelace',
  });

  (getEvents as Mock).mockResolvedValue([event]);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

it('redirects to sign-in without a session', async () => {
  (getSession as Mock).mockResolvedValue(null);

  await expect(loadEventsPage()).rejects.toThrow('NEXT_REDIRECT');

  expect(redirect).toHaveBeenCalledWith('/auth');
  expect(getMemberProfile).not.toHaveBeenCalled();
  expect(getEvents).not.toHaveBeenCalled();
});

it('sends members without a preferred name to onboarding', async () => {
  (getMemberProfile as Mock).mockResolvedValue(null);

  await expect(loadEventsPage()).rejects.toThrow('NEXT_REDIRECT');

  expect(redirect).toHaveBeenCalledWith('/onboarding');
  expect(getEvents).not.toHaveBeenCalled();
});

// The calendar should be the first view members see.
it('displays the calendar by default', async () => {
  renderDashboard(await loadEventsPage());

  expect(screen.getByRole('heading', { name: 'Calendar' })).toBeInTheDocument();

  expect(screen.getByRole('region', { name: 'Team calendar' })).toBeVisible();

  expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true');

  expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByText('Upcoming events')).not.toBeInTheDocument();
});

describe('linked calendar dates', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-01T02:00:00.000Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens on the linked date and lets Today return to the current Eastern date', async () => {
    renderDashboard(await loadEventsPage('2099-11-10'));

    expect(screen.getByRole('heading', { name: 'November 2099' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'November 2099 day 10' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('article')).toHaveTextContent('Weekly build meeting');

    fireEvent.click(screen.getByRole('button', { name: 'Today' }));

    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'November 2026 day 30' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it.each([['2026-02-29'], ['2099-11-1'], ['0099-11-10'], [['2099-11-10', '2099-12-10']]])(
    'uses the current Eastern date for an invalid or ambiguous date %p',
    async (date) => {
      renderDashboard(await loadEventsPage(date));

      expect(screen.getByRole('heading', { name: 'November 2026' })).toBeVisible();
      expect(screen.getByRole('button', { name: 'November 2026 day 30' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    },
  );
});

// Users should be able to switch between both event views.
it('switches between calendar and event list views', async () => {
  renderDashboard(await loadEventsPage());

  fireEvent.click(screen.getByRole('button', { name: 'List' }));

  expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');

  expect(screen.getByText('Weekly build meeting')).toBeVisible();

  expect(screen.queryByRole('region', { name: 'Team calendar' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Month' }));

  expect(screen.getByRole('region', { name: 'Team calendar' })).toBeVisible();

  expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true');
});

it('preserves the selected calendar date while switching views', async () => {
  renderDashboard(await loadEventsPage());

  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  const month = screen.getByRole('heading', { name: /^[A-Z][a-z]+ \d{4}$/ }).textContent;
  fireEvent.click(screen.getByRole('button', { name: `${month} day 15` }));
  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  fireEvent.click(screen.getByRole('button', { name: 'Month' }));

  expect(screen.getByRole('button', { name: `${month} day 15` })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

it('opens the recurring meeting menu by keyboard', async () => {
  renderDashboard(await loadEventsPage());

  const menu = screen.getByRole('button', { name: 'More event actions' });
  fireEvent.keyDown(menu, { key: 'Enter' });
  expect(
    await screen.findByRole('menuitem', { name: 'Schedule recurring meetings' }),
  ).toHaveAttribute('href', '/events/schedule');
});

it('lets Team Admins open the event form from the default calendar', async () => {
  renderDashboard(await loadEventsPage());

  expect(screen.getByRole('region', { name: 'Team calendar' })).toBeVisible();
  const header = screen.getByRole('heading', { name: 'Calendar' }).parentElement;
  expect(header).toBeInstanceOf(HTMLElement);
  fireEvent.click(within(header as HTMLElement).getByRole('button', { name: 'Add event' }));
  expect(screen.getByLabelText('Name', { exact: true })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: /^Cancel$/ }));
  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  expect(screen.getByText('Weekly build meeting')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add event' })).toBeVisible();
});

// Members without management permissions cannot create events.
it('hides management controls for non-admin members', async () => {
  fetchApi.mockResolvedValue({
    status: 200,
    ok: true,
    json: async () => ({ ...seasonView, canManage: false }),
  });

  renderDashboard(await loadEventsPage());

  fireEvent.click(screen.getByRole('button', { name: 'List' }));

  expect(screen.getByText('Weekly build meeting')).toBeVisible();

  expect(screen.queryByRole('button', { name: 'Add event' })).not.toBeInTheDocument();

  expect(screen.queryByRole('button', { name: /^Edit$/ })).not.toBeInTheDocument();

  expect(screen.queryByRole('button', { name: 'Cancel event' })).not.toBeInTheDocument();
});

it.each([401, 403, 503, 'network rejection'])(
  'shows events without management after %s',
  async (failure) => {
    if (typeof failure === 'number') fetchApi.mockResolvedValue({ status: failure, ok: false });
    else fetchApi.mockRejectedValue(new TypeError('fetch failed'));

    renderDashboard(await loadEventsPage());

    fireEvent.click(screen.getByRole('button', { name: 'List' }));

    expect(screen.getByText('Weekly build meeting')).toBeVisible();

    expect(screen.queryByRole('button', { name: 'Add event' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More event actions' })).not.toBeInTheDocument();
  },
);

// Display a recoverable error if the events API fails.
it('explains when events could not be loaded', async () => {
  (getEvents as Mock).mockResolvedValue(null);

  renderDashboard(await loadEventsPage());

  expect(screen.getByText('Events could not be loaded')).toBeInTheDocument();

  expect(screen.getByText('Reload the page to try again.')).toBeInTheDocument();
});

it('creates calendar outreach with registration details through the opportunity API', async () => {
  renderDashboard(await loadEventsPage());
  fetchApi.mockResolvedValueOnce(
    Response.json({
      canManage: true,
      seasonId: 2,
      supervisors: [{ id: 'mentor', name: 'Grace' }],
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add event' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Demo' } });
  fireEvent.keyDown(screen.getByLabelText('Type'), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'Outreach' }));
  expect(await screen.findByText('Grace')).toBeInTheDocument();
  expect(screen.queryByLabelText('Hour contribution')).toBeNull();
  for (const [label, value] of Object.entries({
    Location: 'Library',
    Start: '2099-11-10T12:00',
    End: '2099-11-10T13:00',
    'Registration deadline': '2099-11-09T12:00',
    Capacity: '10',
    'Supervising mentor (optional)': 'mentor',
  }))
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: 'Save opportunity' }));
  await waitFor(() =>
    expect(fetchApi).toHaveBeenLastCalledWith(
      '/api/outreach',
      expect.objectContaining({ method: 'POST' }),
    ),
  );
  expect(JSON.parse(fetchApi.mock.calls.at(-1)?.[1].body)).toMatchObject({
    name: 'Demo',
    capacity: 10,
    supervisorUserId: 'mentor',
    registrationClosesAt: new Date('2099-11-09T12:00').toISOString(),
  });
});

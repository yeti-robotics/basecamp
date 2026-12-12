import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSession } from '../../lib/auth';
import { getEvents } from '../../lib/events';
import { getMemberProfile } from '../../lib/roster';
import EventsPage from './page';

// Mock backend requests so tests do not require a real API or database.
jest.mock('../../lib/auth', () => ({ getSession: jest.fn() }));
jest.mock('../../lib/events', () => ({ getEvents: jest.fn() }));
jest.mock('../../lib/roster', () => ({ getMemberProfile: jest.fn() }));
jest.mock('next/headers', () => ({ headers: jest.fn() }));

jest.mock('next/navigation', () => ({
  redirect: jest.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
  useRouter: () => ({ refresh: jest.fn() }),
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
const fetchApi = jest.fn();

function loadEventsPage(date?: string | string[]) {
  return EventsPage({ searchParams: Promise.resolve({ date }) });
}

// Reset mock data before each test to keep tests independent.
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(headers).mockResolvedValue(new Headers({ cookie: 'session=user-1' }));
  globalThis.fetch = fetchApi;
  fetchApi.mockReset();
  fetchApi.mockResolvedValue({ status: 200, ok: true, json: async () => seasonView });
  jest.spyOn(console, 'error').mockImplementation(() => {});

  (getSession as jest.Mock).mockResolvedValue(session);

  (getMemberProfile as jest.Mock).mockResolvedValue({
    name: 'Ada',
    preferredName: 'Ada Lovelace',
  });

  (getEvents as jest.Mock).mockResolvedValue([event]);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

it('redirects to sign-in without a session', async () => {
  (getSession as jest.Mock).mockResolvedValue(null);

  await expect(loadEventsPage()).rejects.toThrow('NEXT_REDIRECT');

  expect(redirect).toHaveBeenCalledWith('/auth');
  expect(getMemberProfile).not.toHaveBeenCalled();
  expect(getEvents).not.toHaveBeenCalled();
});

it('sends members without a preferred name to onboarding', async () => {
  (getMemberProfile as jest.Mock).mockResolvedValue(null);

  await expect(loadEventsPage()).rejects.toThrow('NEXT_REDIRECT');

  expect(redirect).toHaveBeenCalledWith('/onboarding');
  expect(getEvents).not.toHaveBeenCalled();
});

// The calendar should be the first view members see.
it('displays the calendar by default', async () => {
  render(await loadEventsPage());

  expect(screen.getByRole('heading', { name: 'Events' })).toBeInTheDocument();

  expect(screen.getByRole('region', { name: 'Team calendar' })).toBeVisible();

  expect(screen.getByRole('button', { name: 'Calendar' })).toHaveAttribute('aria-pressed', 'true');

  expect(screen.getByRole('button', { name: 'Event list' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

describe('linked calendar dates', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-01T02:00:00.000Z') });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens on the linked date and lets Today return to the current Eastern date', async () => {
    render(await loadEventsPage('2099-11-10'));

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
      render(await loadEventsPage(date));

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
  render(await loadEventsPage());

  fireEvent.click(screen.getByRole('button', { name: 'Event list' }));

  expect(screen.getByRole('button', { name: 'Event list' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  expect(screen.getByText('Weekly build meeting')).toBeVisible();

  expect(screen.queryByRole('region', { name: 'Team calendar' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));

  expect(screen.getByRole('region', { name: 'Team calendar' })).toBeVisible();

  expect(screen.getByRole('button', { name: 'Calendar' })).toHaveAttribute('aria-pressed', 'true');
});

it('lets Team Admins open the event form from the default calendar', async () => {
  render(await loadEventsPage());

  expect(screen.getByRole('region', { name: 'Team calendar' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Schedule recurring meetings' })).toHaveAttribute(
    'href',
    '/events/schedule',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add event' }));
  expect(screen.getByLabelText('Name', { exact: true })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: /^Cancel$/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Event list' }));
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

  render(await loadEventsPage());

  fireEvent.click(screen.getByRole('button', { name: 'Event list' }));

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

    render(await loadEventsPage());

    fireEvent.click(screen.getByRole('button', { name: 'Event list' }));

    expect(screen.getByText('Weekly build meeting')).toBeVisible();

    expect(screen.queryByRole('button', { name: 'Add event' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Schedule recurring meetings' }),
    ).not.toBeInTheDocument();
  },
);

// Display a recoverable error if the events API fails.
it('explains when events could not be loaded', async () => {
  (getEvents as jest.Mock).mockResolvedValue(null);

  render(await loadEventsPage());

  expect(screen.getByText('Events could not be loaded')).toBeInTheDocument();

  expect(screen.getByText('Reload the page to try again.')).toBeInTheDocument();
});

import { defaultRules } from '@repo/contracts/forms';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, type Mock, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { SeasonManager } from './SeasonManager';

vi.mock('next/headers', () => ({ headers: () => new Headers({ cookie: 'session=fixture' }) }));
const mockRefresh = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ refresh: mockRefresh }));

const suggestedDates = { startsOn: '2027-05-15', endsOn: '2028-05-14' };

beforeEach(() => {
  global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) as Mock;
});

it('shows current, upcoming, and past seasons with their date ranges', () => {
  renderDashboard(
    <SeasonManager
      seasons={[
        { id: 1, name: '2025–26', startsOn: '2025-05-15', endsOn: '2026-05-14', period: 'past' },
        { id: 2, name: '2026–27', startsOn: '2026-05-15', endsOn: '2027-05-14', period: 'current' },
        {
          id: 3,
          name: '2027–28',
          startsOn: '2027-05-15',
          endsOn: '2028-05-14',
          period: 'upcoming',
        },
      ]}
      currentSeasonId={2}
      canManage={false}
      canBootstrap={false}
      suggestedDates={suggestedDates}
    />,
  );

  expect(screen.getByRole('heading', { name: 'Seasons' })).toBeInTheDocument();
  expect(screen.getByText('Current season')).toBeInTheDocument();
  expect(screen.getByText('Past season')).toBeInTheDocument();
  expect(screen.getByText('Upcoming season')).toBeInTheDocument();
  expect(screen.getByText('2025–26')).toBeInTheDocument();
  expect(screen.getByText(/May 15, 2027/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Create season' })).not.toBeInTheDocument();
});

it('shows the no-current-season state and suggests default dates for the first admin', () => {
  renderDashboard(
    <SeasonManager
      seasons={[]}
      currentSeasonId={null}
      canManage={false}
      canBootstrap
      suggestedDates={suggestedDates}
    />,
  );

  expect(screen.getByText('No season is active today.')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('2027–28');
  expect(screen.getByRole('button', { name: 'Start date' })).toHaveTextContent('May 15');
  expect(screen.getByRole('button', { name: 'End date' })).toHaveTextContent('May 14');
});

it('selects a season date from the calendar and keeps the date-only value', async () => {
  renderDashboard(
    <SeasonManager
      seasons={[]}
      currentSeasonId={null}
      canManage
      canBootstrap={false}
      suggestedDates={suggestedDates}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Start date' }));
  fireEvent.click(screen.getByLabelText(/May 20(?:th)?, 2027/));

  expect(screen.getByRole('button', { name: 'Start date' })).toHaveTextContent('May 20');
  fireEvent.click(screen.getByRole('button', { name: 'Create season' }));

  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/seasons$/),
      expect.objectContaining({
        body: JSON.stringify({
          startsOn: '2027-05-20',
          endsOn: '2028-05-14',
        }),
      }),
    ),
  );
});

it('creates a season through the authenticated action and refreshes the page', async () => {
  mockRefresh.mockClear();
  renderDashboard(
    <SeasonManager
      seasons={[]}
      currentSeasonId={null}
      canManage
      canBootstrap={false}
      suggestedDates={suggestedDates}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Create season' }));

  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/seasons$/),
      expect.objectContaining({
        method: 'POST',
        headers: new Headers({ 'Content-Type': 'application/json', cookie: 'session=fixture' }),
        cache: 'no-store',
        body: JSON.stringify(suggestedDates),
      }),
    ),
  );
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledOnce());
});

it('opens the selected season inline and discards edits before adding a season', () => {
  renderDashboard(
    <SeasonManager
      seasons={[
        { id: 1, name: '2026–27', startsOn: '2026-05-15', endsOn: '2027-05-14', period: 'current' },
      ]}
      currentSeasonId={1}
      canManage
      canBootstrap={false}
      suggestedDates={suggestedDates}
    />,
  );
  expect(screen.queryByLabelText('Season name')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
  expect(screen.getByRole('status')).toHaveTextContent('2026–27');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add season' }));
  expect(screen.getByRole('status')).toHaveTextContent('2027–28');
  expect(screen.getByRole('button', { name: 'Start date' })).toHaveTextContent('May 15, 2027');
});

it('updates the preview when a season crosses into the next year', () => {
  renderDashboard(
    <SeasonManager
      seasons={[]}
      currentSeasonId={null}
      canManage
      canBootstrap={false}
      suggestedDates={{ startsOn: '2026-05-15', endsOn: '2026-12-31' }}
    />,
  );
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent(/^Season name 2026$/);
  fireEvent.click(screen.getByRole('button', { name: 'End date' }));
  fireEvent.click(screen.getByLabelText(/January 1(?:st)?, 2027/));
  expect(screen.getByRole('status')).toHaveTextContent('2026–27');
});

it('preserves the rules being edited across refreshes and reports a concurrent change', async () => {
  const rules = (threshold: number) =>
    defaultRules.map((rule) => (rule.audience === 'rookie' ? { ...rule, threshold } : rule));
  const manager = (threshold: number) => (
    <SeasonManager
      seasons={[
        { id: 1, name: '2026–27', startsOn: '2026-05-15', endsOn: '2027-05-14', period: 'current' },
      ]}
      currentSeasonId={1}
      canManage
      canBootstrap={false}
      suggestedDates={suggestedDates}
      requirements={{ seasonId: 1, rules: rules(threshold) }}
    />
  );
  const { rerender } = renderDashboard(manager(50));
  const target = () => screen.getByRole('spinbutton', { name: 'Rookie outreach (hours)' });
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save requirements' }));
  fireEvent.change(target(), { target: { value: '55' } });
  save();
  await screen.findByText('Requirements saved.');
  fireEvent.change(target(), { target: { value: '60' } });
  rerender(manager(65));
  vi.mocked(global.fetch).mockResolvedValueOnce(
    Response.json({ message: 'Reload to review changes.' }, { status: 409 }),
  );
  save();
  expect(await screen.findByRole('alert')).toHaveTextContent('Reload to review changes.');
  const body = JSON.parse(String(vi.mocked(global.fetch).mock.calls.at(-1)?.[1]?.body));
  expect(body.originalRules).toEqual(rules(55));
  expect(body.rules).toEqual(rules(60));
  expect(target()).toHaveValue(60);
});

it('guards a pending save and permits retry after a network failure', async () => {
  let fail!: () => void;
  vi.mocked(global.fetch).mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        fail = () => reject(new TypeError('offline'));
      }),
  );
  renderDashboard(
    <SeasonManager
      seasons={[]}
      currentSeasonId={null}
      canManage
      canBootstrap={false}
      suggestedDates={suggestedDates}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create season' }));
  const saving = await screen.findByRole('button', { name: 'Saving…' });
  expect(saving).toBeDisabled();
  fireEvent.click(saving);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  fail();
  expect(await screen.findByText(/Check your connection/)).toBeVisible();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Create season' })).toBeEnabled());
});

it.each([
  [
    'the API validation message',
    Response.json({ message: 'Season dates overlap 2026–27' }, { status: 409 }),
    'Season dates overlap 2026–27',
  ],
  [
    'the fallback for a non-JSON failure',
    new Response('<h1>Bad request</h1>', { status: 400 }),
    'Could not save the season. Check your connection and try again.',
  ],
  [
    'that season creation is temporarily unavailable',
    new Response(null, { status: 503 }),
    'Season creation is temporarily unavailable. Wait a minute and try again.',
  ],
])('shows %s when a season cannot be created', async (_, response, message) => {
  mockRefresh.mockClear();
  vi.mocked(global.fetch).mockResolvedValueOnce(response);
  renderDashboard(
    <SeasonManager
      seasons={[]}
      currentSeasonId={null}
      canManage
      canBootstrap={false}
      suggestedDates={suggestedDates}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Create season' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.getByRole('button', { name: 'Create season' })).toBeEnabled();
  expect(mockRefresh).not.toHaveBeenCalled();
});

it('rejects an inverted season before writing and keeps the chosen dates', async () => {
  renderDashboard(
    <SeasonManager
      seasons={[]}
      currentSeasonId={null}
      canManage
      canBootstrap={false}
      suggestedDates={{ startsOn: '2027-05-15', endsOn: '2027-05-14' }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create season' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'End date must be on or after start date',
  );
  expect(screen.getByRole('button', { name: 'End date' })).toHaveTextContent('May 14');
  expect(global.fetch).not.toHaveBeenCalled();
});

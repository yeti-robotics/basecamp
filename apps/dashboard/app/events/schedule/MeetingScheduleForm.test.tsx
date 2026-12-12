import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { MeetingScheduleForm } from './MeetingScheduleForm';

const seasons = [{ id: 1, name: '2026–27', startsOn: '2026-05-15', endsOn: '2027-05-14' }];
const fetchMock = vi.fn();
const meeting = {
  date: '2026-12-15',
  startsAt: '2026-12-15T23:00:00.000Z',
  endsAt: '2026-12-16T02:00:00.000Z',
  period: 1,
  alreadyScheduled: false,
};
const preview = {
  name: 'Practice',
  location: 'Workshop',
  meetings: [meeting],
  breaks: [{ name: 'School holiday', startsOn: '2026-12-22', endsOn: '2026-12-22' }],
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  globalThis.fetch = fetchMock;
});

const originalFetch = globalThis.fetch;
afterEach(() => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
});

function setup(availableSeasons = seasons) {
  renderDashboard(
    <MeetingScheduleForm seasons={availableSeasons} preferredSeasonId={1} today="2026-12-15" />,
  );
  fireEvent.change(screen.getByLabelText('Meeting name'), { target: { value: 'Practice' } });
  fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Workshop' } });
  const period = within(screen.getByRole('group', { name: /^Schedule period 1$/ }));
  fireEvent.change(period.getByLabelText('Last date'), { target: { value: '2026-12-22' } });
  fireEvent.change(period.getByLabelText('Start time (ET)'), { target: { value: '18:00' } });
  fireEvent.change(period.getByLabelText('End time (ET)'), { target: { value: '21:00' } });
  return period;
}

it('preserves the draft when returning from preview and sends the same schedule on publish', async () => {
  fetchMock
    .mockResolvedValueOnce({ ok: true, json: async () => preview })
    .mockResolvedValueOnce({ ok: true, json: async () => preview })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ published: 1, alreadyScheduled: 0 }) });
  const period = setup();
  fireEvent.click(period.getByRole('checkbox', { name: 'Tuesday' }));
  fireEvent.click(period.getByRole('button', { name: 'Add weekly time' }));
  fireEvent.click(period.getByRole('button', { name: 'Remove weekly time 2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add schedule period' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove schedule period 2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add break' }));
  const holiday = within(screen.getByRole('group', { name: /^Break 1$/ }));
  fireEvent.change(holiday.getByLabelText('Break name'), { target: { value: 'School holiday' } });
  fireEvent.change(holiday.getByLabelText('First date'), { target: { value: '2026-12-22' } });

  fireEvent.click(screen.getByRole('button', { name: 'Preview schedule' }));
  expect(await screen.findByRole('heading', { name: 'Review meeting dates' })).toBeVisible();
  expect(screen.getByText('School holiday')).toBeVisible();
  expect(screen.getByText('Tue, Dec 15')).toBeVisible();
  const call = fetchMock.mock.calls[0];
  if (!call) throw new Error('Expected a request to preview the meeting schedule');
  const [path, request] = call;
  expect(path).toBe('/api/events/recurring/preview');
  const body = request.body;
  expect(JSON.parse(body)).toMatchObject({
    seasonId: 1,
    periods: [
      {
        startsOn: '2026-12-15',
        endsOn: '2026-12-22',
        times: [{ days: [2], startsAt: '18:00', endsAt: '21:00' }],
      },
    ],
    breaks: preview.breaks,
  });

  fireEvent.click(screen.getByRole('button', { name: 'Edit schedule' }));
  expect(screen.getByLabelText('Break name')).toHaveValue('School holiday');
  fireEvent.click(screen.getByRole('button', { name: 'Edit schedule period 1' }));
  expect(screen.getByRole('checkbox', { name: 'Tuesday' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Preview schedule' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Publish 1 meeting' }));
  expect(await screen.findByRole('heading', { name: '1 meeting published' })).toBeVisible();
  expect(fetchMock).toHaveBeenLastCalledWith(
    '/api/events/recurring',
    expect.objectContaining({ body }),
  );
});

it('summarizes completed periods and restores their dates and hours after removal', () => {
  const period = setup();
  fireEvent.click(period.getByRole('checkbox', { name: 'Thursday' }));
  fireEvent.click(period.getByRole('checkbox', { name: 'Tuesday' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add schedule period' }));

  expect(period.queryByLabelText('Start time (ET)')).toBeNull();
  expect(period.getByText('Tue, Thu')).toBeVisible();
  expect(period.getByText(/6:00\s*–\s*9:00\s*PM ET/)).toBeVisible();
  expect(
    within(screen.getByRole('group', { name: 'Schedule period 2' })).getByLabelText('First date'),
  ).toHaveValue('2026-12-23');

  fireEvent.click(period.getByRole('button', { name: 'Remove schedule period 1' }));
  expect(screen.getByRole('status')).toHaveTextContent('Schedule period 1 removed.');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  const restored = within(screen.getByRole('group', { name: 'Schedule period 1' }));
  fireEvent.click(restored.getByRole('button', { name: 'Edit schedule period 1' }));
  expect(restored.getByLabelText('Last date')).toHaveValue('2026-12-22');
  expect(restored.getByLabelText('End time (ET)')).toHaveValue('21:00');
  expect(restored.getByRole('checkbox', { name: 'Thursday' })).toBeChecked();
});

it('opens a collapsed period when its dates are outside the selected season', () => {
  const period = setup([
    ...seasons,
    { id: 2, name: '2027–28', startsOn: '2027-05-15', endsOn: '2028-05-14' },
  ]);
  fireEvent.click(period.getByRole('checkbox', { name: 'Tuesday' }));
  fireEvent.click(period.getByRole('button', { name: 'Done editing schedule period 1' }));
  expect(period.queryByLabelText('First date')).toBeNull();

  fireEvent.change(screen.getByLabelText('Season'), { target: { value: '2' } });
  expect(period.getByLabelText('First date')).toBeVisible();
  expect(period.getByLabelText('First date')).toBeInvalid();
  fireEvent.click(screen.getByRole('button', { name: 'Preview schedule' }));
  expect(fetchMock).not.toHaveBeenCalled();
});

it('asks for a weekday before sending a preview and shows service errors on retry', async () => {
  fetchMock.mockResolvedValueOnce({
    ok: false,
    json: async () => ({ message: 'All meeting dates in schedule period 1 fall during breaks.' }),
  });
  const period = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Preview schedule' }));
  expect(screen.getByText('Choose at least one day.')).toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();

  fireEvent.click(period.getByRole('checkbox', { name: 'Tuesday' }));
  await waitFor(() => expect(screen.queryByText('Choose at least one day.')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Preview schedule' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'All meeting dates in schedule period 1 fall during breaks.',
  );
  expect(screen.getByLabelText('Meeting name')).toHaveValue('Practice');
});

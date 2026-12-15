import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api-server';
import { renderDashboard } from '@/src/render-dashboard';
import PresentPage from './page';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/lib/require-member', () => ({ requireMember: vi.fn() }));
vi.mock('@/lib/team-time-zone-server', () => ({ getTeamTimeZone: async () => 'America/New_York' }));
vi.mock('@/lib/api-server', () => ({ apiFetch: vi.fn() }));

const snapshot = {
  at: '2025-01-15T19:00:00.000Z',
  members: [
    { id: '1', name: 'Maya Chen', checkedInAt: '2025-01-15T18:00:00Z' },
    { id: '2', name: 'Ada Lee', checkedInAt: '2025-01-15T18:45:00Z' },
  ],
};

function page(at?: string) {
  return PresentPage({ searchParams: Promise.resolve({ at }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiFetch).mockImplementation(async () => Response.json(snapshot));
});

it('keeps the name filter when switching from live to a team-local snapshot', async () => {
  const view = renderDashboard(await page());
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Ada Lee');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'CHEN' } });
  expect(screen.getByText('Maya Chen')).toBeVisible();
  expect(screen.queryByText('Ada Lee')).toBeNull();
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ ...snapshot, members: [] }));
  view.rerender(await page('2025-01-15T14:00'));
  expect(apiFetch).toHaveBeenLastCalledWith(
    '/api/attendance/records/present?at=2025-01-15T19%3A00%3A00.000Z',
  );
  expect(screen.getByText('No matching sign-in')).toBeVisible();
  expect(screen.queryByText('Maya Chen')).toBeNull();
  const live = screen.getByRole('link', { name: 'Go live' });
  expect(live).toHaveAttribute('href', '/attendance/present');
});

it('shows the selected time and preserves its clock time when changing days', async () => {
  renderDashboard(await page(snapshot.at));
  fireEvent.click(screen.getByRole('button', { name: /Jan 15, 2025.*2:00 PM ET/ }));
  const input = screen.getByLabelText(/Team date and time/);
  fireEvent.click(screen.getByRole('button', { name: /January 10/ }));
  expect(input).toHaveValue('2025-01-10T14:00');
  fireEvent.change(input, { target: { value: '2025-01-10T12:30' } });
  expect(input).toHaveValue('2025-01-10T12:30');
  fireEvent.click(screen.getByRole('button', { name: '1 hour ago' }));
  expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/attendance\/present\?at=/));
});

it('submits the same instant for an unchanged second occurrence of a repeated hour', async () => {
  const at = '2025-11-02T06:30:00.000Z';
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ at, members: [] }));
  renderDashboard(await page(at));
  fireEvent.click(screen.getByRole('button', { name: /Attendance at/ }));
  const input = screen.getByLabelText<HTMLInputElement>(/Team date and time/);
  expect(input).toHaveValue('2025-11-02T01:30');
  expect(new FormData(input.form!).get('at')).toBe(at);
  fireEvent.change(input, { target: { value: '2025-11-02T02:30' } });
  expect(new FormData(input.form!).get('at')).toBe('2025-11-02T02:30');
});

it('rejects skipped team times without fetching a roster', async () => {
  renderDashboard(await page('2025-03-09T02:30'));
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a valid past time');
  expect(apiFetch).not.toHaveBeenCalled();
});

it('keeps denial and a service failure distinct from empty attendance', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(new Response(null, { status: 403 }));
  const view = renderDashboard(await page());
  expect(screen.getByRole('alert')).toHaveTextContent('Only mentors and Team Admins');
  expect(screen.queryByRole('searchbox')).toBeNull();
  vi.mocked(apiFetch).mockRejectedValueOnce(new Error('offline'));
  view.rerender(await page());
  expect(screen.getByRole('alert')).toHaveTextContent('Attendance is unavailable');
});

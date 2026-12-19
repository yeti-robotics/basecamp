import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, type Mock, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { WebAttendance } from './WebAttendance';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => {
  vi.clearAllMocks();
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ checkedInAt: null }),
  }) as Mock;
});

it('shows current status and signs in with only the four-digit code', async () => {
  (global.fetch as Mock)
    .mockResolvedValueOnce({ ok: true, json: async () => ({ checkedInAt: null }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ message: 'Signed in successfully' }) })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ checkedInAt: '2026-10-15T14:00:00Z' }),
    });
  renderDashboard(<WebAttendance />);
  await waitFor(() => expect(screen.getByText('Not signed in')).toBeInTheDocument());
  const code = screen.getByLabelText('Facility code');
  expect(code).toHaveAttribute('autocomplete', 'off');
  expect(code).toHaveAttribute('data-1p-ignore');
  expect(code).toHaveAttribute('data-bwignore', 'true');
  expect(code).toHaveAttribute('inputmode', 'numeric');
  fireEvent.change(code, { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/attendance/check-in',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: '0042' }) }),
    ),
  );
  await waitFor(() => expect(screen.getByText('You signed in.')).toBeInTheDocument());
  expect(screen.getByText('Signed in')).toBeInTheDocument();
  expect(refresh).toHaveBeenCalled();
});

it('uses the same code form to sign out an open session', async () => {
  (global.fetch as Mock)
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ checkedInAt: '2026-10-15T14:00:00Z' }),
    })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ message: 'Signed out successfully' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ checkedInAt: null }) });
  renderDashboard(<WebAttendance />);
  await waitFor(() => expect(screen.getByText('Signed in')).toBeInTheDocument());
  fireEvent.change(screen.getByLabelText('Facility code'), { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

  await waitFor(() => expect(screen.getByText('Not signed in')).toBeInTheDocument());
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/attendance/check-out',
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: '0042' }) }),
  );
});

it('shows a rate limit error and clears the submitted code', async () => {
  (global.fetch as Mock)
    .mockResolvedValueOnce({ ok: true, json: async () => ({ checkedInAt: null }) })
    .mockResolvedValueOnce({ ok: false, status: 429 });
  renderDashboard(<WebAttendance />);
  await waitFor(() => expect(screen.getByText('Not signed in')).toBeInTheDocument());
  fireEvent.change(screen.getByLabelText('Facility code'), { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Wait one minute'));
  expect(screen.getByLabelText('Facility code')).toHaveValue('');
});

it('refreshes the current state after a duplicate transition and explains the conflict', async () => {
  (global.fetch as Mock)
    .mockResolvedValueOnce({ ok: true, json: async () => ({ checkedInAt: null }) })
    .mockResolvedValueOnce({ ok: false, status: 409 })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ checkedInAt: '2026-10-15T14:00:00Z' }),
    });
  renderDashboard(<WebAttendance />);
  await waitFor(() => expect(screen.getByText('Not signed in')).toBeInTheDocument());
  fireEvent.change(screen.getByLabelText('Facility code'), { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('state changed'));
  expect(screen.getByText('Signed in')).toBeInTheDocument();
});

it('shows the eligibility error without enabling the attendance form', async () => {
  (global.fetch as Mock).mockResolvedValueOnce({ ok: false, status: 403 });
  renderDashboard(<WebAttendance />);

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'An active season membership is required',
  );
  expect(screen.queryByLabelText('Facility code')).not.toBeInTheDocument();
});

it('ignores an older status poll that finishes after check-in', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    const checkedOut = { ok: true, json: async () => ({ checkedInAt: null }) };
    let finishPoll = () => {};
    const stalePoll = new Promise((resolve) => {
      finishPoll = () => resolve(checkedOut);
    });
    (global.fetch as Mock)
      .mockResolvedValueOnce(checkedOut)
      .mockReturnValueOnce(stalePoll)
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ checkedInAt: '2026-10-15T14:00:00Z' }),
      });

    renderDashboard(<WebAttendance />);
    const checkIn = await screen.findByRole('button', { name: 'Sign in' });
    act(() => vi.advanceTimersByTime(15_000));
    fireEvent.change(screen.getByLabelText('Facility code'), { target: { value: '0042' } });
    fireEvent.click(checkIn);
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeEnabled();

    await act(async () => finishPoll());
    expect(screen.getByText('Signed in')).toBeInTheDocument();
    expect(refresh).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the facility code available for correction when it is invalid or expired', async () => {
  (global.fetch as Mock)
    .mockResolvedValueOnce({ ok: true, json: async () => ({ checkedInAt: null }) })
    .mockResolvedValueOnce({ ok: false, status: 400 });
  renderDashboard(<WebAttendance />);
  const code = await screen.findByLabelText('Facility code');
  fireEvent.change(code, { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Use the current code on the facility display',
  );
  expect(code).toHaveValue('0042');
  expect(code).toHaveAttribute('aria-invalid', 'true');
  expect(code).toHaveFocus();
});

it('seeds once and accepts only newer server snapshots', async () => {
  const now = Date.now();
  const snapshot = (updatedAt: number, checkedInAt: string | null) => (
    <WebAttendance
      initialSession={{ updatedAt, data: { session: { checkedInAt }, error: null } }}
    />
  );
  const { rerender } = renderDashboard(snapshot(now, null));
  expect(screen.getByText('Not signed in')).toBeVisible();
  rerender(snapshot(now + 1000, '2026-10-15T14:00:00Z'));
  expect(await screen.findByText('Signed in')).toBeVisible();
  rerender(snapshot(now - 1000, null));
  expect(screen.getByText('Signed in')).toBeVisible();
  expect(global.fetch).not.toHaveBeenCalled();
});

it('hides stale actions after a failed poll and recovers on return', async () => {
  (global.fetch as Mock).mockRejectedValueOnce(new Error('offline'));
  renderDashboard(
    <WebAttendance
      initialSession={{
        updatedAt: Date.now(),
        data: { session: { checkedInAt: null }, error: null },
      }}
    />,
  );
  expect(screen.getByLabelText('Facility code')).toBeInTheDocument();
  act(() => window.dispatchEvent(new Event('visibilitychange')));
  expect(await screen.findByRole('alert')).toHaveTextContent('Attendance status is unavailable');
  expect(screen.queryByLabelText('Facility code')).not.toBeInTheDocument();
  act(() => window.dispatchEvent(new Event('visibilitychange')));
  expect(await screen.findByLabelText('Facility code')).toBeInTheDocument();
});

it.each([
  [new Response(null, { status: 401 }), 'Your session has expired'],
  [Response.json({ checkedInAt: 'bad date' }), 'Attendance status is unavailable'],
] as const)('rejects unavailable or invalid session responses', async (response, message) => {
  (global.fetch as Mock).mockResolvedValueOnce(response);
  renderDashboard(<WebAttendance />);
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.queryByLabelText('Facility code')).not.toBeInTheDocument();
});

it('lets a slow status poll finish instead of restarting it every interval', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    let finishPoll = (_response: unknown) => {};
    (global.fetch as Mock).mockReturnValueOnce(
      new Promise((resolve) => {
        finishPoll = resolve;
      }),
    );
    renderDashboard(
      <WebAttendance
        initialSession={{
          updatedAt: Date.now(),
          data: { session: { checkedInAt: null }, error: null },
        }}
      />,
    );

    act(() => vi.advanceTimersByTime(15_000));
    expect(global.fetch).toHaveBeenCalledOnce();
    act(() => vi.advanceTimersByTime(30_000));
    expect(global.fetch).toHaveBeenCalledOnce();

    await act(async () =>
      finishPoll({ ok: true, json: async () => ({ checkedInAt: '2026-10-15T14:00:00Z' }) }),
    );
    expect(await screen.findByText('Signed in')).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(15_000));
    expect(global.fetch).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('offers one-step sign-in for a missing sign-out', async () => {
  (global.fetch as Mock).mockResolvedValueOnce(
    Response.json({ checkedInAt: null, missingSignOut: true }),
  );
  renderDashboard(<WebAttendance />);
  expect(await screen.findByText(/last visit is missing a sign-out/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Facility code'), { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/attendance/check-in',
      expect.objectContaining({ method: 'POST' }),
    ),
  );
});

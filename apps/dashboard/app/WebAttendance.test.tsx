import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, type Mock, vi } from 'vitest';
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
  render(<WebAttendance />);
  await waitFor(() =>
    expect(screen.getByText('You are currently checked out.')).toBeInTheDocument(),
  );
  fireEvent.change(screen.getByLabelText('Attendance code'), { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));

  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/attendance/check-in',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: '0042' }) }),
    ),
  );
  await waitFor(() => expect(screen.getByText('You checked in.')).toBeInTheDocument());
  expect(screen.getByText('You are currently checked in.')).toBeInTheDocument();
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
  render(<WebAttendance />);
  await waitFor(() =>
    expect(screen.getByText('You are currently checked in.')).toBeInTheDocument(),
  );
  fireEvent.change(screen.getByLabelText('Attendance code'), { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check out' }));

  await waitFor(() =>
    expect(screen.getByText('You are currently checked out.')).toBeInTheDocument(),
  );
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/attendance/check-out',
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: '0042' }) }),
  );
});

it('shows a rate limit error and clears the submitted code', async () => {
  (global.fetch as Mock)
    .mockResolvedValueOnce({ ok: true, json: async () => ({ checkedInAt: null }) })
    .mockResolvedValueOnce({ ok: false, status: 429 });
  render(<WebAttendance />);
  await waitFor(() =>
    expect(screen.getByText('You are currently checked out.')).toBeInTheDocument(),
  );
  fireEvent.change(screen.getByLabelText('Attendance code'), { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Wait one minute'));
  expect(screen.getByLabelText('Attendance code')).toHaveValue('');
});

it('refreshes the current state after a duplicate transition and explains the conflict', async () => {
  (global.fetch as Mock)
    .mockResolvedValueOnce({ ok: true, json: async () => ({ checkedInAt: null }) })
    .mockResolvedValueOnce({ ok: false, status: 409 })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ checkedInAt: '2026-10-15T14:00:00Z' }),
    });
  render(<WebAttendance />);
  await waitFor(() =>
    expect(screen.getByText('You are currently checked out.')).toBeInTheDocument(),
  );
  fireEvent.change(screen.getByLabelText('Attendance code'), { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check in' }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('state changed'));
  expect(screen.getByText('You are currently checked in.')).toBeInTheDocument();
});

it('shows the eligibility error without enabling the attendance form', async () => {
  (global.fetch as Mock).mockResolvedValueOnce({ ok: false, status: 403 });
  render(<WebAttendance />);

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'An active season membership is required',
  );
  expect(screen.queryByLabelText('Attendance code')).not.toBeInTheDocument();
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

    render(<WebAttendance />);
    const checkIn = await screen.findByRole('button', { name: 'Check in' });
    act(() => vi.advanceTimersByTime(15_000));
    fireEvent.change(screen.getByLabelText('Attendance code'), { target: { value: '0042' } });
    fireEvent.click(checkIn);
    expect(await screen.findByRole('button', { name: 'Check out' })).toBeEnabled();

    await act(async () => finishPoll());
    expect(screen.getByText('You are currently checked in.')).toBeInTheDocument();
    expect(refresh).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

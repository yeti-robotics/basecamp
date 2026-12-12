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
  render(<WebAttendance />);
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
  render(<WebAttendance />);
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
  render(<WebAttendance />);
  await waitFor(() => expect(screen.getByText('Not signed in')).toBeInTheDocument());
  fireEvent.change(screen.getByLabelText('Facility code'), { target: { value: '0042' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('state changed'));
  expect(screen.getByText('Signed in')).toBeInTheDocument();
});

it('shows the eligibility error without enabling the attendance form', async () => {
  (global.fetch as Mock).mockResolvedValueOnce({ ok: false, status: 403 });
  render(<WebAttendance />);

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

    render(<WebAttendance />);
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
  render(<WebAttendance />);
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

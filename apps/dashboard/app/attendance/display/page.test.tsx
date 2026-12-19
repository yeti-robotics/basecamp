import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Display } from './Display';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { setCookie, deleteCookie } = vi.hoisted(() => ({
  setCookie: vi.fn(),
  deleteCookie: vi.fn(),
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ set: setCookie, delete: deleteCookie }),
  headers: async () => new Headers(),
}));

const seed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('facility display page', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    deleteCookie.mockReset();
    setCookie.mockReset();
    vi.restoreAllMocks();
  });

  it('reports code generation failure instead of leaving only a placeholder', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ secret: 'invalid!', expiresAt: Date.now() + 60_000 }),
    });

    render(<Display authenticated={true} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Try reloading the page.');
  });

  it('does not blame the password for a server failure', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 503 });

    render(<Display authenticated={false} />);
    const input = await screen.findByLabelText('Display password');
    fireEvent.change(input, { target: { value: 'mentor-configured-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock display' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the display.');
    expect(input).toHaveValue('');
  });

  it('unlocks with the mentor password, shows the code, and clears it on logout', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(270_000);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        status: 204,
        headers: {
          getSetCookie: () => [
            'attendance_display=test-token; HttpOnly; Secure; Path=/; Max-Age=43200',
          ],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ secret: seed, expiresAt: 43_470_000 }),
      });
    globalThis.fetch = fetchMock as typeof fetch;

    render(<Display authenticated={false} />);
    const input = await screen.findByLabelText('Display password');
    fireEvent.change(input, { target: { value: 'mentor-configured-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock display' }));

    expect(await screen.findByText('0489')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      expect.stringMatching(/attendance-display\/login$/),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ password: 'mentor-configured-password' }),
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Unlock display' })).toBeEnabled(),
    );
    expect(screen.queryByText('0489')).not.toBeInTheDocument();
    expect(setCookie).toHaveBeenCalledWith(
      'attendance_display',
      'test-token',
      expect.objectContaining({ httpOnly: true, secure: true, maxAge: 43200 }),
    );
    expect(deleteCookie).toHaveBeenCalledWith('attendance_display');
  });

  it('clears the code when a refocused monitor has been revoked', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(270_000);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ secret: seed, expiresAt: 43_470_000 }),
      })
      .mockResolvedValueOnce({ status: 401 });
    globalThis.fetch = fetchMock;

    render(<Display authenticated={true} />);
    expect(await screen.findByText('0489')).toBeInTheDocument();
    window.dispatchEvent(new Event('focus'));
    expect(await screen.findByLabelText('Display password')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/attendance-display/session',
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(screen.queryByText('0489')).not.toBeInTheDocument();
  });

  it('keeps logout retryable when the server does not clear the session', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(270_000);
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ secret: seed, expiresAt: 43_470_000 }),
    });
    globalThis.fetch = fetchMock as typeof fetch;

    deleteCookie.mockImplementationOnce(() => {
      throw new Error('Cookie failure');
    });
    render(<Display authenticated={true} />);
    expect(await screen.findByText('0489')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));

    const retry = await screen.findByRole('button', { name: 'Retry log out' });
    expect(screen.queryByText('0489')).not.toBeInTheDocument();
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Unlock display' })).toBeEnabled(),
    );
    expect(deleteCookie).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Retry log out' })).not.toBeInTheDocument();
  });

  it('aborts a pending seed when locking even if logout fails', async () => {
    const fetch = vi.fn().mockReturnValue(new Promise(() => {}));
    globalThis.fetch = fetch;
    deleteCookie.mockImplementationOnce(() => {
      throw new Error('Cookie failure');
    });
    render(<Display authenticated />);
    fireEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('button', { name: 'Retry log out' })).toBeVisible();
    expect(fetch.mock.calls[0]?.[1].signal.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('locks an expired display without retrying the seed', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ status: 401 });
    render(<Display authenticated />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Display session expired');
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });
});

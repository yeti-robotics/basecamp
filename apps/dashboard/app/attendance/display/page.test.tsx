import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DisplayPage from './page';

const seed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('facility display page', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('reports code generation failure instead of leaving only a placeholder', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ secret: 'invalid!', expiresAt: Date.now() + 60_000 }),
    });

    render(<DisplayPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Try reloading the page.');
  });

  it('does not blame the password for a server failure', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({ ok: false, status: 503 });

    render(<DisplayPage />);
    const input = await screen.findByLabelText('Display password');
    fireEvent.change(input, { target: { value: 'mentor-configured-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock display' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the display.');
    expect(input).toHaveValue('mentor-configured-password');
  });

  it('unlocks with the mentor password, shows the code, and clears it on logout', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(270_000);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({ ok: true, status: 204 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ secret: seed, expiresAt: 43_470_000 }),
      })
      .mockResolvedValueOnce({ ok: true, status: 204 });
    globalThis.fetch = fetchMock as typeof fetch;

    render(<DisplayPage />);
    const input = await screen.findByLabelText('Display password');
    fireEvent.change(input, { target: { value: 'mentor-configured-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock display' }));

    expect(await screen.findByText('0489')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/attendance-display/login',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('button', { name: 'Unlock display' })).toBeInTheDocument();
    expect(screen.queryByText('0489')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/attendance-display/logout',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );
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

    render(<DisplayPage />);
    expect(await screen.findByText('0489')).toBeInTheDocument();
    window.dispatchEvent(new Event('focus'));
    expect(await screen.findByLabelText('Display password')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/attendance-display/session',
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(screen.queryByText('0489')).not.toBeInTheDocument();
  });

  it('keeps logout retryable when the API does not clear the session', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(270_000);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ secret: seed, expiresAt: 43_470_000 }),
      })
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 204 });
    globalThis.fetch = fetchMock as typeof fetch;

    render(<DisplayPage />);
    expect(await screen.findByText('0489')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));

    expect(await screen.findByRole('button', { name: 'Retry log out' })).toBeInTheDocument();
    expect(screen.queryByText('0489')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry log out' }));
    expect(await screen.findByRole('button', { name: 'Unlock display' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry log out' })).not.toBeInTheDocument();
  });
});

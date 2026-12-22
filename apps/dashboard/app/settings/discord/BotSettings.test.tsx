import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, type Mock, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { BotSettings, type BotStatus } from './BotSettings';

const status: BotStatus = {
  desiredEnabled: false,
  tokenConfigured: false,
  connection: 'off',
  statusMessage: 'YETI ARE YOU READY?',
};

beforeEach(() => {
  global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => status }) as Mock;
});

it('shows whether the token is configured and the observed connection state', () => {
  renderDashboard(
    <BotSettings initialStatus={{ ...status, tokenConfigured: true, connection: 'connected' }} />,
  );
  expect(screen.getByText('Token saved')).toBeInTheDocument();
  expect(screen.getByText('Connected')).toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Enable Discord bot' })).not.toBeChecked();
});

it('saves a write-only token without enabling the bot and clears the input', async () => {
  const savedStatus = { ...status, tokenConfigured: true };
  global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => savedStatus }) as Mock;
  renderDashboard(<BotSettings initialStatus={status} />);
  fireEvent.change(screen.getByLabelText('Discord bot token'), {
    target: { value: 'plain-secret-token' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save token' }));

  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/settings/bot/token',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ token: 'plain-secret-token' }),
      }),
    ),
  );
  await waitFor(() => expect(screen.getByLabelText('Discord bot token')).toHaveValue(''));
  expect(screen.getByText('Token saved')).toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Enable Discord bot' })).not.toBeChecked();
  expect(document.body).not.toHaveTextContent('plain-secret-token');
});

it('enables after token setup, displays connection states, and disables cleanly', async () => {
  const connecting = {
    ...status,
    tokenConfigured: true,
    desiredEnabled: true,
    connection: 'connecting' as const,
  };
  const connected = { ...connecting, connection: 'connected' as const };
  const off = { ...connected, desiredEnabled: false, connection: 'off' as const };
  (global.fetch as Mock)
    .mockResolvedValueOnce({ ok: true, json: async () => connecting })
    .mockResolvedValueOnce({ ok: true, json: async () => connected })
    .mockResolvedValueOnce({ ok: true, json: async () => off });
  renderDashboard(<BotSettings initialStatus={{ ...status, tokenConfigured: true }} />);

  fireEvent.click(screen.getByRole('switch', { name: 'Enable Discord bot' }));
  await waitFor(() => expect(screen.getByText('Connecting')).toBeInTheDocument());
  await waitFor(() => expect(screen.getByText('Connected')).toBeInTheDocument());
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/settings/bot/enabled',
    expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ enabled: true }),
    }),
  );

  fireEvent.click(screen.getByRole('switch', { name: 'Enable Discord bot' }));
  await waitFor(() => expect(screen.getByText('Off')).toBeInTheDocument());
});

it('allows disabling while an enable request is still pending', async () => {
  const pending: Array<(value: { ok: boolean; json: () => Promise<BotStatus> }) => void> = [];
  global.fetch = vi.fn((url: string) => {
    if (url === '/api/settings/bot/enabled') {
      return new Promise((resolve) => pending.push(resolve));
    }
    return Promise.resolve({
      ok: true,
      json: async () => ({
        ...status,
        tokenConfigured: true,
        desiredEnabled: false,
        connection: 'off',
      }),
    });
  }) as Mock;
  renderDashboard(<BotSettings initialStatus={{ ...status, tokenConfigured: true }} />);
  const toggle = screen.getByRole('switch', { name: 'Enable Discord bot' });
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  await waitFor(() => expect(pending).toHaveLength(2));
  const writes = (global.fetch as Mock).mock.calls.filter(
    ([url]) => url === '/api/settings/bot/enabled',
  );
  expect(writes.map(([, request]) => JSON.parse(request.body))).toEqual([
    { enabled: true },
    { enabled: false },
  ]);
  const resolveEnable = pending[0];
  const resolveDisable = pending[1];
  if (!resolveEnable || !resolveDisable) throw new Error('Expected enable and disable requests');
  resolveDisable({ ok: true, json: async () => ({ ...status, tokenConfigured: true }) });
  resolveEnable({
    ok: true,
    json: async () => ({
      ...status,
      tokenConfigured: true,
      desiredEnabled: true,
      connection: 'connected',
    }),
  });
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(screen.getByText('Off')).toBeInTheDocument());
});

it('shows a safe failure state and retries with the saved setting', async () => {
  const connected = {
    desiredEnabled: true,
    tokenConfigured: true,
    connection: 'connected' as const,
    statusMessage: 'YETI ARE YOU READY?',
  };
  global.fetch = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        desiredEnabled: true,
        tokenConfigured: true,
        connection: 'failed',
        statusMessage: 'YETI ARE YOU READY?',
      }),
    })
    .mockResolvedValue({ ok: true, json: async () => connected }) as Mock;
  renderDashboard(
    <BotSettings
      initialStatus={{
        desiredEnabled: true,
        tokenConfigured: true,
        connection: 'failed',
        statusMessage: 'YETI ARE YOU READY?',
        message: 'Discord rejected the saved bot token. Replace it in Settings and retry.',
      }}
    />,
  );
  expect(screen.getByText('Discord could not connect')).toBeInTheDocument();
  expect(
    screen.getByText('Discord rejected the saved bot token. Replace it in Settings and retry.'),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry connection' }));
  await waitFor(() => expect(screen.getByText('Connected')).toBeInTheDocument());
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/settings/bot/enabled',
    expect.objectContaining({ body: JSON.stringify({ enabled: true }) }),
  );
});

it('saves a custom Discord status message', async () => {
  const saved = { ...status, statusMessage: 'Scrimmage tonight' };
  global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => saved }) as Mock;
  renderDashboard(
    <BotSettings initialStatus={{ ...status, statusMessage: 'YETI ARE YOU READY?' }} />,
  );

  const input = screen.getByLabelText('Status message');
  expect(input).toHaveValue('YETI ARE YOU READY?');
  fireEvent.change(input, { target: { value: '   ' } });
  expect(screen.getByRole('button', { name: 'Save status message' })).toBeDisabled();
  fireEvent.change(input, { target: { value: 'Scrimmage tonight' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save status message' }));

  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/settings/bot/status-message',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ statusMessage: 'Scrimmage tonight' }),
      }),
    ),
  );
  expect(input).toHaveValue('Scrimmage tonight');
});

it('supports keyboard use of the shadcn switch', () => {
  global.fetch = vi.fn(() => new Promise(() => undefined)) as Mock;
  renderDashboard(<BotSettings initialStatus={{ ...status, tokenConfigured: true }} />);
  const toggle = screen.getByRole('switch', { name: 'Enable Discord bot' });
  toggle.focus();
  expect(toggle).toHaveFocus();
  expect(toggle).toBeEnabled();
  expect(toggle).toHaveAttribute('type', 'button');
});

it('preserves a draft across server refreshes and ignores older snapshots', async () => {
  const now = Date.now();
  const { rerender } = renderDashboard(<BotSettings initialStatus={status} updatedAt={now} />);
  const input = screen.getByLabelText('Status message');
  fireEvent.change(input, { target: { value: 'Unsaved status' } });
  rerender(
    <BotSettings
      initialStatus={{ ...status, tokenConfigured: true, statusMessage: 'New status' }}
      updatedAt={now + 500}
    />,
  );
  expect(await screen.findByText('Token saved')).toBeVisible();
  rerender(<BotSettings initialStatus={status} updatedAt={now - 500} />);
  expect(screen.getByText('Token saved')).toBeVisible();
  expect(input).toHaveValue('Unsaved status');
  expect(global.fetch).not.toHaveBeenCalled();
});

it('forgets a failed token draft and reconciles with a single status request', async () => {
  (global.fetch as Mock).mockResolvedValueOnce({ ok: false, status: 403 });
  renderDashboard(<BotSettings initialStatus={status} />);
  fireEvent.change(screen.getByLabelText('Discord bot token'), { target: { value: 'test-token' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save token' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The token could not be saved');
  expect(screen.getByLabelText('Discord bot token')).toHaveValue('');
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(global.fetch).toHaveBeenLastCalledWith(
    '/api/settings/bot',
    expect.objectContaining({ cache: 'no-store' }),
  );
});

it('skips hidden polls, refetches once on return and aborts the request when unmounted', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  try {
    (global.fetch as Mock).mockReturnValueOnce(new Promise(() => {}));
    const { unmount } = renderDashboard(
      <BotSettings initialStatus={status} updatedAt={Date.now()} />,
    );
    act(() => vi.advanceTimersByTime(3000));
    expect(global.fetch).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    expect(global.fetch).toHaveBeenCalledOnce();
    const signal: AbortSignal = (global.fetch as Mock).mock.calls[0]?.[1].signal;
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  } finally {
    visibility.mockRestore();
    vi.useRealTimers();
  }
});

it('removes settings when a poll detects revoked access', async () => {
  (global.fetch as Mock).mockResolvedValueOnce({ ok: false, status: 403 });
  const { rerender } = renderDashboard(<BotSettings initialStatus={status} />);
  fireEvent.change(screen.getByLabelText('Discord bot token'), {
    target: { value: 'draft-token' },
  });
  act(() => window.dispatchEvent(new Event('visibilitychange')));
  expect(await screen.findByRole('alert')).toHaveTextContent('Bot settings are unavailable');
  expect(screen.queryByLabelText('Discord bot token')).not.toBeInTheDocument();

  rerender(<BotSettings initialStatus={status} updatedAt={Date.now() + 500} />);
  expect(await screen.findByLabelText('Discord bot token')).toHaveValue('');
});

const tokenSaved: BotStatus = { ...status, tokenConfigured: true };
const connectedStatus: BotStatus = {
  ...tokenSaved,
  desiredEnabled: true,
  connection: 'connected',
};

function pendingPoll() {
  let finish = (_response: unknown) => {};
  const response = new Promise((resolve) => {
    finish = resolve;
  });
  return { response, finish };
}

it('lets a slow status poll finish instead of restarting it every interval', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    const poll = pendingPoll();
    (global.fetch as Mock).mockReturnValueOnce(poll.response);
    renderDashboard(<BotSettings initialStatus={tokenSaved} updatedAt={Date.now()} />);

    act(() => vi.advanceTimersByTime(1000));
    expect(global.fetch).toHaveBeenCalledOnce();
    act(() => vi.advanceTimersByTime(3000));
    expect(global.fetch).toHaveBeenCalledOnce();

    await act(async () => poll.finish({ ok: true, json: async () => connectedStatus }));
    expect(await screen.findByText('Connected')).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(1000));
    expect(global.fetch).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('cancels an in-flight poll when a setting changes so its older status is ignored', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    const poll = pendingPoll();
    const connecting = { ...connectedStatus, connection: 'connecting' as const };
    (global.fetch as Mock)
      .mockReturnValueOnce(poll.response)
      .mockResolvedValueOnce({ ok: true, json: async () => connecting })
      .mockResolvedValueOnce({ ok: true, json: async () => connectedStatus });
    renderDashboard(<BotSettings initialStatus={tokenSaved} updatedAt={Date.now()} />);

    act(() => vi.advanceTimersByTime(1000));
    const pollSignal: AbortSignal = (global.fetch as Mock).mock.calls[0]?.[1].signal;
    fireEvent.click(screen.getByRole('switch', { name: 'Enable Discord bot' }));
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(pollSignal.aborted).toBe(true);

    await act(async () => poll.finish({ ok: true, json: async () => tokenSaved }));
    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Enable Discord bot' })).toBeChecked();
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the last status after a failed poll and recovers on the next one', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    (global.fetch as Mock)
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce({ ok: true, json: async () => connectedStatus });
    renderDashboard(<BotSettings initialStatus={tokenSaved} updatedAt={Date.now()} />);

    await act(async () => vi.advanceTimersByTime(1000));
    expect(global.fetch).toHaveBeenCalledOnce();
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await act(async () => vi.advanceTimersByTime(1000));
    expect(await screen.findByText('Connected')).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

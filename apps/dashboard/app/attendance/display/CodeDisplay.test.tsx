import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CodeDisplay } from './CodeDisplay';

const seed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const startMs = 270_000;
const expiresAt = startMs + 43_200_000;

describe('facility code display', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] }).setSystemTime(startMs);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rotates a four-digit code locally and clears it when the session expires', async () => {
    const onExpired = vi.fn();
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as typeof fetch;

    render(<CodeDisplay secret={seed} expiresAt={expiresAt} onExpired={onExpired} />);
    expect(await screen.findByText('0489')).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('New code in 30s');
    await act(async () => {
      vi.advanceTimersByTime(29_000);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('New code in 1s');
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('New code in 30s');
    expect(await screen.findByText('3154')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    vi.setSystemTime(new Date(expiresAt));
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(screen.queryByText('3154')).not.toBeInTheDocument();
    expect(onExpired).toHaveBeenCalledTimes(1);
  });
});

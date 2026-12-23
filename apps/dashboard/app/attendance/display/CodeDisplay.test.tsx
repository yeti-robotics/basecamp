import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AttendanceQueryProvider } from '../../AttendanceQueryProvider';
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

  it.each([
    [1_736_011_320_000, '1794', 'N.I.R.D.', 'St. Louis, Missouri'],
    [960_000, '0250', 'The Dynamos', 'Colonie, New York'],
    [114_810_000, '0013', 'Triskadekamanics', null],
  ])('shows the team for code at %i', async (time, code, team, location) => {
    vi.setSystemTime(time);
    render(<CodeDisplay secret={seed} expiresAt={time + 60_000} onExpired={vi.fn()} />, {
      wrapper: AttendanceQueryProvider,
    });

    expect(await screen.findByText(code)).toBeInTheDocument();
    const name = await screen.findByText(team);
    if (location) {
      expect(screen.getByText(location)).toBeVisible();
    } else {
      expect(name.parentElement).toHaveTextContent(/^TriskadekamanicsFacility code$/);
    }
  });

  it('rotates a four-digit code locally and clears it when the session expires', async () => {
    const onExpired = vi.fn();
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as typeof fetch;

    render(<CodeDisplay secret={seed} expiresAt={expiresAt} onExpired={onExpired} />, {
      wrapper: AttendanceQueryProvider,
    });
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
    const team = await screen.findByText('Robo-Razzaitore "THE RAZZ"');
    vi.setSystemTime(startMs);
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(await screen.findByText('0489')).toBeInTheDocument();
    expect(team).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    vi.setSystemTime(new Date(expiresAt));
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    expect(screen.queryByText('0489')).not.toBeInTheDocument();
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('shows the facility code when the team directory fails to load', async () => {
    const loadDirectory = vi.fn(() => {
      throw new Error('Directory unavailable');
    });
    vi.doMock('./teams.json', loadDirectory);

    try {
      vi.setSystemTime(1_736_011_320_000);
      render(<CodeDisplay secret={seed} expiresAt={Date.now() + 60_000} onExpired={vi.fn()} />, {
        wrapper: AttendanceQueryProvider,
      });

      await vi.waitFor(() => expect(loadDirectory).toHaveBeenCalledOnce());
      expect(await screen.findByText('1794')).toBeInTheDocument();
      expect(screen.getByRole('timer')).toBeVisible();
      expect(screen.queryByText('N.I.R.D.')).not.toBeInTheDocument();
    } finally {
      vi.doUnmock('./teams.json');
    }
  });
});

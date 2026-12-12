import { fireEvent, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { switchAuthUser } from '../lib/auth-client';
import { navigateAfterAuth } from '../lib/auth-navigation';
import { ImpersonationButton } from './ImpersonationButton';

vi.mock('../lib/auth-client', () => ({ switchAuthUser: vi.fn() }));
vi.mock('../lib/auth-navigation', () => ({ navigateAfterAuth: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

it('opens a fresh page after switching to the selected roster user', async () => {
  vi.mocked(switchAuthUser).mockResolvedValue(null);
  renderDashboard(<ImpersonationButton target={{ id: 'student', name: 'Fixture Student' }} />);

  const button = screen.getByRole('button', { name: 'View as user: Fixture Student' });
  fireEvent.click(button);
  await waitFor(() => expect(navigateAfterAuth).toHaveBeenCalledWith('/', 'replace'));
  expect(switchAuthUser).toHaveBeenCalledWith('student');
  expect(button).toBeDisabled();
});

it('shows a failed stop and lets the maintainer retry', async () => {
  vi.mocked(switchAuthUser).mockResolvedValueOnce({});
  vi.mocked(switchAuthUser).mockResolvedValueOnce(null);
  renderDashboard(<ImpersonationButton />);

  const button = screen.getByRole('button', { name: 'Stop impersonating' });
  fireEvent.click(button);
  await waitFor(() => expect(button).toBeEnabled());
  expect(toast.error).toHaveBeenCalledWith('Could not switch accounts. Try again.');

  fireEvent.click(button);
  await waitFor(() => expect(navigateAfterAuth).toHaveBeenCalledWith('/roster', 'replace'));
});

it('allows retry when the impersonation request rejects', async () => {
  vi.mocked(toast.error).mockClear();
  vi.mocked(switchAuthUser).mockRejectedValueOnce(new TypeError('Offline'));
  renderDashboard(<ImpersonationButton target={{ id: 'student', name: 'Fixture Student' }} />);

  const button = screen.getByRole('button', { name: 'View as user: Fixture Student' });
  fireEvent.click(button);
  await waitFor(() => expect(button).toBeEnabled());
  expect(toast.error).toHaveBeenCalledWith('Could not switch accounts. Try again.');
});

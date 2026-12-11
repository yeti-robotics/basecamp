import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { switchAuthUser } from '../lib/auth-client';
import { navigateAfterAuth } from '../lib/auth-navigation';
import { ImpersonationButton } from './ImpersonationButton';

jest.mock('../lib/auth-client', () => ({ switchAuthUser: jest.fn() }));
jest.mock('../lib/auth-navigation', () => ({ navigateAfterAuth: jest.fn() }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));

it('opens a fresh page after switching to the selected roster user', async () => {
  jest.mocked(switchAuthUser).mockResolvedValue(null);
  render(<ImpersonationButton target={{ id: 'student', name: 'Fixture Student' }} />);

  const button = screen.getByRole('button', { name: 'View as user: Fixture Student' });
  fireEvent.click(button);
  await waitFor(() => expect(navigateAfterAuth).toHaveBeenCalledWith('/', 'replace'));
  expect(switchAuthUser).toHaveBeenCalledWith('student');
});

it('shows a failed stop and lets the maintainer retry', async () => {
  jest.mocked(switchAuthUser).mockResolvedValueOnce({});
  jest.mocked(switchAuthUser).mockResolvedValueOnce(null);
  render(<ImpersonationButton />);

  const button = screen.getByRole('button', { name: 'Stop impersonating' });
  fireEvent.click(button);
  await waitFor(() => expect(button).toBeEnabled());
  expect(toast.error).toHaveBeenCalledWith('Could not switch accounts. Try again.');

  fireEvent.click(button);
  await waitFor(() => expect(navigateAfterAuth).toHaveBeenCalledWith('/roster', 'replace'));
});

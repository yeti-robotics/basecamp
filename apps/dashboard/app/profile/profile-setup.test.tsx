import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { navigateAfterAuth } from '../../lib/auth-navigation';
import { ProfileSetup } from './profile-setup';

const refresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh }),
}));
jest.mock('../../lib/auth-navigation', () => ({ navigateAfterAuth: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ name: 'Alex Member', preferredName: 'Sam Rivers' }),
  }) as jest.Mock;
});

it('saves a new preferred name and returns to the dashboard', async () => {
  render(<ProfileSetup initialName="" />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Preferred name' }), {
    target: { value: 'Sam Rivers' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  await waitFor(() => expect(navigateAfterAuth).toHaveBeenCalledWith('/', 'replace'));
  expect(global.fetch).toHaveBeenCalledWith('/api/roster/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ preferredName: 'Sam Rivers' }),
  });
  expect(refresh).not.toHaveBeenCalled();
});

it('submits the visible name when the browser fills the input without a React change event', async () => {
  render(<ProfileSetup initialName="" />);
  screen.getByRole<HTMLInputElement>('textbox', { name: 'Preferred name' }).value = 'Sam Rivers';
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  await waitFor(() => expect(navigateAfterAuth).toHaveBeenCalledWith('/', 'replace'));
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/roster/profile',
    expect.objectContaining({ body: JSON.stringify({ preferredName: 'Sam Rivers' }) }),
  );
});

it('lets members edit their name and reports save errors', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    json: async () => ({ message: 'Enter a name between 1 and 80 characters' }),
  }) as jest.Mock;
  render(<ProfileSetup initialName="Sam Rivers" />);

  expect(screen.getByRole('textbox', { name: 'Preferred name' })).toHaveValue('Sam Rivers');
  expect(screen.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute('href', '/');
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Enter a name between 1 and 80 characters',
  );
  expect(navigateAfterAuth).not.toHaveBeenCalled();
});

it('explains a profile response that does not confirm the saved name', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => null,
  }) as jest.Mock;
  render(<ProfileSetup initialName="" />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Preferred name' }), {
    target: { value: 'Sam Rivers' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save your name.');
  expect(navigateAfterAuth).not.toHaveBeenCalled();
});

it('explains when the profile API cannot be reached', async () => {
  global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as jest.Mock;
  render(<ProfileSetup initialName="" />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Preferred name' }), {
    target: { value: 'Sam Rivers' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not save your name. Check your connection and try again.',
  );
  expect(navigateAfterAuth).not.toHaveBeenCalled();
});

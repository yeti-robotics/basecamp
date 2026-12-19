import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, type Mock, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { navigateAfterAuth } from '../../lib/auth-navigation';
import { ProfileSetup } from './profile-setup';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh }),
}));
vi.mock('../../lib/auth-navigation', () => ({ navigateAfterAuth: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ name: 'Alex Member', preferredName: 'Sam Rivers' }),
  }) as Mock;
});

it('saves a new preferred name and returns to the dashboard', async () => {
  renderDashboard(<ProfileSetup firstName="" lastName="" />);
  fireEvent.change(screen.getByRole('textbox', { name: 'First name' }), {
    target: { value: 'Sam' },
  });
  fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Rivers' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  await waitFor(() => expect(navigateAfterAuth).toHaveBeenCalledWith('/', 'replace'));
  expect(global.fetch).toHaveBeenCalledWith('/api/roster/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-Basecamp-Onboarding': '1' },
    body: JSON.stringify({ firstName: 'Sam', lastName: 'Rivers' }),
  });
  expect(refresh).not.toHaveBeenCalled();
});

it('submits the visible name when the browser fills the input without a React change event', async () => {
  renderDashboard(<ProfileSetup firstName="" lastName="" />);
  screen.getByRole<HTMLInputElement>('textbox', { name: 'First name' }).value = 'Sam';
  screen.getByLabelText<HTMLInputElement>('Last name').value = 'Rivers';
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  await waitFor(() => expect(navigateAfterAuth).toHaveBeenCalledWith('/', 'replace'));
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/roster/profile',
    expect.objectContaining({ body: JSON.stringify({ firstName: 'Sam', lastName: 'Rivers' }) }),
  );
});

it('lets members edit their name and reports save errors', async () => {
  global.fetch = vi.fn().mockResolvedValue({
    ok: false,
    json: async () => ({ message: 'Use 80 characters or fewer for your full name.' }),
  }) as Mock;
  renderDashboard(<ProfileSetup firstName="Sam" lastName="Rivers" editing />);

  expect(screen.getByRole('textbox', { name: 'First name' })).toHaveValue('Sam');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  fireEvent.input(screen.getByLabelText('First name'), { target: { value: 'Samuel' } });
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(screen.getByLabelText('First name')).toHaveValue('Sam');
  fireEvent.input(screen.getByLabelText('First name'), { target: { value: 'Samuel' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Use 80 characters or fewer for your full name.',
  );
  expect(navigateAfterAuth).not.toHaveBeenCalled();
});

it('explains a profile response that does not confirm the saved name', async () => {
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => null,
  }) as Mock;
  renderDashboard(<ProfileSetup firstName="" lastName="" />);
  fireEvent.change(screen.getByRole('textbox', { name: 'First name' }), {
    target: { value: 'Sam' },
  });
  fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Rivers' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save your name.');
  expect(navigateAfterAuth).not.toHaveBeenCalled();
});

it('explains when the profile API cannot be reached', async () => {
  global.fetch = vi.fn().mockRejectedValue(new Error('offline')) as Mock;
  renderDashboard(<ProfileSetup firstName="" lastName="" />);
  fireEvent.change(screen.getByRole('textbox', { name: 'First name' }), {
    target: { value: 'Sam' },
  });
  fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Rivers' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not save your name. Check your connection and try again.',
  );
  expect(navigateAfterAuth).not.toHaveBeenCalled();
});

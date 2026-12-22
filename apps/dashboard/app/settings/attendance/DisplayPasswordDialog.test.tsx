import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DisplayPasswordDialog } from './DisplayPasswordDialog';

vi.mock('@/lib/auth', () => ({ getSession: async () => ({ user: { id: 'admin' } }) }));
vi.mock('@/lib/seasons', () => ({
  getSeasons: async () => ({ status: 'ok', view: { canManage: true } }),
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ cookie: 'session=test' }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
});

function enter(password: string, confirmation = password) {
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), {
    target: { value: confirmation },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
}

it('keeps invalid and mismatched passwords local', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  render(<DisplayPasswordDialog configured={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Set password' }));
  for (const invalid of ['short', ' '.repeat(10), 'x'.repeat(129)]) {
    enter(invalid);
    expect(await screen.findByRole('alert')).toHaveTextContent('8–128');
  }
  enter('new-password', 'other-password');
  expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match');
  expect(request).not.toHaveBeenCalled();
});

it('keeps the dialog open on failure and clears passwords and visibility on cancel', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 403 }));
  render(<DisplayPasswordDialog configured />);
  const trigger = screen.getByRole('button', { name: 'Change password' });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByLabelText('Show passwords'));
  expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'text');
  enter('new-password');
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(trigger);
  expect(screen.getByLabelText('New password')).toHaveValue('');
  expect(screen.getByLabelText('Confirm new password')).toHaveValue('');
  expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'password');
  expect(screen.queryByRole('alert')).toBeNull();
});

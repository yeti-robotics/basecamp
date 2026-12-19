import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CreditRules } from './CreditRules';

vi.mock('@/lib/auth', () => ({ getSession: async () => ({ user: { id: 'admin' } }) }));
vi.mock('@/lib/seasons', () => ({
  getSeasons: async () => ({ status: 'ok', view: { canManage: true } }),
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ cookie: 'session=test' }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

const rules = { staleMinutes: 1080, creditMinutes: 90, meetingPercent: null };

function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Save credit rules' }));
}

it('submits a percentage with a fallback and preserves the draft for retry', async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ status: 204 });
  vi.stubGlobal('fetch', request);
  render(<CreditRules rules={rules} />);
  fireEvent.change(screen.getByLabelText('Credit method'), { target: { value: 'percentage' } });
  fireEvent.change(screen.getByLabelText(/Scheduled meeting percentage/), {
    target: { value: '65' },
  });
  save();
  expect(await screen.findByText(/Could not save/)).toBeVisible();
  expect(screen.getByLabelText('Credit method')).toHaveValue('percentage');
  expect(screen.getByLabelText(/Scheduled meeting percentage/)).toHaveValue(65);
  save();
  expect(await screen.findByText('Credit rules saved.')).toBeVisible();
  expect(request).toHaveBeenLastCalledWith(
    expect.stringContaining('/api/settings/attendance/credit'),
    expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ ...rules, meetingPercent: 65 }),
    }),
  );
});

it('rejects credit longer than the minimum without writing settings', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  render(<CreditRules rules={rules} />);
  fireEvent.change(screen.getByLabelText('Minimum elapsed minutes'), { target: { value: '30' } });
  save();
  expect(await screen.findByText(/Credit minutes cannot exceed/)).toBeVisible();
  expect(request).not.toHaveBeenCalled();
});

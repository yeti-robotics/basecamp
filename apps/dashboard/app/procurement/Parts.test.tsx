import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { PartStatus, Parts } from './Parts';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('keeps the part draft after a rejected write and refreshes only after a successful retry', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({
      ok: false,
      json: async () => ({ message: 'Part number already exists' }),
    })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 1 }) });
  vi.stubGlobal('fetch', request);
  renderDashboard(<Parts view={{ items: [], canManage: true }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add part' }));
  fireEvent.change(screen.getByLabelText('Part name'), { target: { value: 'Bracket' } });
  fireEvent.change(screen.getByLabelText('Part number'), { target: { value: 'BR-1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create part' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Part number already exists');
  expect(screen.getByLabelText('Part name')).toHaveValue('Bracket');
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Create part' }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(request).toHaveBeenCalledTimes(2);
});

it('hides part controls without permission and preserves completion quantity when saving fails', async () => {
  const part = {
    id: 1,
    name: 'Bracket',
    partNumber: 'BR-1',
    source: 'manufactured',
    status: 'in_progress',
    quantityOnHand: 0,
  };
  const { rerender } = renderDashboard(
    <PartStatus
      detail={{ part, movements: [], orders: [], canRequest: false, canManage: false }}
    />,
  );
  expect(screen.queryByRole('button', { name: 'Save status' })).toBeNull();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: false, json: async () => ({ message: 'Try again' }) }),
  );
  rerender(
    <PartStatus detail={{ part, movements: [], orders: [], canRequest: false, canManage: true }} />,
  );
  fireEvent.change(screen.getByLabelText('Manufacturing status'), {
    target: { value: 'complete' },
  });
  fireEvent.change(screen.getByLabelText('Completed quantity'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save status' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Try again');
  expect(screen.getByLabelText('Completed quantity')).toHaveValue(2);
  expect(refresh).not.toHaveBeenCalled();
});

it('lets a member request an order and keeps the draft on failure', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, json: async () => ({ message: 'Unavailable' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 2 }) });
  vi.stubGlobal('fetch', request);
  const part = {
    id: 1,
    name: 'Bearing',
    partNumber: 'BR-2',
    source: 'purchased',
    status: null,
    quantityOnHand: 0,
  };
  renderDashboard(
    <PartStatus detail={{ part, movements: [], orders: [], canRequest: true, canManage: false }} />,
  );
  fireEvent.change(screen.getByLabelText('Seller'), { target: { value: 'Supplier' } });
  fireEvent.change(screen.getByLabelText('Order quantity'), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Request order' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable');
  expect(screen.getByLabelText('Seller')).toHaveValue('Supplier');
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Request order' }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(JSON.parse(request.mock.calls[1]![1].body)).toEqual({
    partId: 1,
    seller: 'Supplier',
    quantity: 3,
  });
});

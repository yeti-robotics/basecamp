import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getProcurementParts } from '@/lib/procurement-server';
import { requireMember } from '@/lib/require-member';
import ProcurementPage from './page';

vi.mock('@/lib/require-member', () => ({ requireMember: vi.fn() }));
vi.mock('@/lib/procurement-server', () => ({ getProcurementParts: vi.fn() }));
vi.mock('./Parts', () => ({ Parts: () => <h2>Parts</h2> }));

it('checks membership before loading and renders the procurement areas', async () => {
  vi.mocked(getProcurementParts).mockResolvedValue({ items: [], canManage: false });
  render(await ProcurementPage());
  expect(requireMember).toHaveBeenCalled();
  expect(vi.mocked(requireMember).mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(getProcurementParts).mock.invocationCallOrder[0]!,
  );
  expect(screen.getByRole('heading', { level: 1, name: 'Procurement' })).toBeVisible();
  for (const name of ['Orders', 'Parts', 'Inventory movements'])
    expect(screen.getByRole('heading', { level: 2, name })).toBeVisible();
});

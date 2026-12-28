import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { requireMember } from '../../lib/require-member';
import ProcurementPage from './page';

vi.mock('../../lib/require-member', () => ({ requireMember: vi.fn() }));

it('checks membership and renders the procurement areas', async () => {
  render(await ProcurementPage());

  expect(requireMember).toHaveBeenCalled();
  expect(screen.getByRole('heading', { level: 1, name: 'Procurement' })).toBeVisible();
  for (const name of ['Orders', 'Parts', 'Inventory movements']) {
    expect(screen.getByRole('heading', { level: 2, name })).toBeVisible();
  }
});

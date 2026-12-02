import { render, screen } from '@testing-library/react';
import { requireMember } from '../../lib/require-member';
import ProcurementPage from './page';

jest.mock('../../lib/require-member', () => ({ requireMember: jest.fn() }));

it('checks membership and renders the procurement areas', async () => {
  render(await ProcurementPage());

  expect(requireMember).toHaveBeenCalled();
  expect(screen.getByRole('heading', { level: 1, name: 'Procurement' })).toBeVisible();
  for (const name of ['Orders', 'Parts', 'Inventory movements']) {
    expect(screen.getByRole('heading', { level: 2, name })).toBeVisible();
  }
});

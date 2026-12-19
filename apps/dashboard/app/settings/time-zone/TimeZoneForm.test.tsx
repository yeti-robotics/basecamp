import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { TimeZoneForm } from './TimeZoneForm';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

it('follows refreshed settings until the admin starts editing', () => {
  const { rerender } = renderDashboard(<TimeZoneForm current="UTC" />);
  const zone = screen.getByLabelText('Team time zone');
  rerender(<TimeZoneForm current="America/Chicago" />);
  expect(zone).toHaveValue('America/Chicago');
  fireEvent.change(zone, { target: { value: 'America/New_York' } });
  rerender(<TimeZoneForm current="UTC" />);
  expect(zone).toHaveValue('America/New_York');
});

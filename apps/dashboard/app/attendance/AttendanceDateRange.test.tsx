import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { AttendanceDateRange } from './AttendanceDateRange';

function Search() {
  const [range, setRange] = useState({ from: '2026-11-01', to: '' });
  return (
    <form aria-label="Search">
      <AttendanceDateRange {...range} onChange={(from, to) => setRange({ from, to })} />
    </form>
  );
}

it('submits calendar days for complete and open-ended filters and clears both bounds', () => {
  render(<Search />);
  const form = screen.getByRole('form');
  const open = () => fireEvent.click(screen.getByRole('button', { name: /^Date range/ }));
  expect(form).toHaveFormValues({ from: '2026-11-01', to: '' });
  open();
  fireEvent.click(screen.getByRole('button', { name: /November 8/ }));
  expect(form).toHaveFormValues({ from: '2026-11-01', to: '2026-11-08' });
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Clear dates' }));
  expect(form).toHaveFormValues({ from: '', to: '' });
  fireEvent.click(screen.getByRole('button', { name: /^To / }));
  fireEvent.click(screen.getByRole('button', { name: /November 10/ }));
  expect(form).toHaveFormValues({ from: '', to: '2026-11-10' });
  open();
  fireEvent.click(screen.getByRole('button', { name: /November 15/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(form).toHaveFormValues({ from: '2026-11-15', to: '' });
});

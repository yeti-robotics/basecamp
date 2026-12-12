import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ProgramReport } from './ProgramReport';

it('counts only expected present and absent dates toward volunteer attendance rates', () => {
  const outcomes = ['present', 'absent', 'excused', null] as const;
  const sessions = outcomes.map((_, id) => ({
    id,
    name: 'Robotics club',
    startsAt: `2026-05-0${id + 1}T17:00:00Z`,
    endsAt: `2026-05-0${id + 1}T19:00:00Z`,
    registeredCount: 2,
    capacity: 2,
    status: 'scheduled' as const,
    heldAt: id < 2 ? '2026-05-01T19:01:00Z' : null,
    impactNotes: null,
  }));
  const marks = outcomes.map((outcome, eventId) => ({
    eventId,
    userId: 'a',
    name: 'Avery',
    outcome,
    creditedHours: eventId === 0 ? 1.5 : 0,
    source: 'roster',
  }));
  render(
    <ProgramReport
      sessions={sessions}
      marks={[...marks, { ...marks[2]!, userId: 'b', name: 'Blair' }]}
      select={vi.fn()}
      programId={3}
      peopleReached={12}
    />,
  );
  const trends = within(screen.getByRole('table', { name: 'Monthly participation' }));
  expect(trends.getByRole('row', { name: /May 2026/ })).toHaveTextContent('50%');
  const table = within(screen.getByRole('table', { name: 'Attendance matrix' }));
  expect(table.getByRole('row', { name: /Avery/ })).toHaveTextContent('50%');
  expect(table.getByRole('row', { name: /Blair/ })).not.toHaveTextContent('%');
  expect(screen.getByText('1.5 volunteer hours')).toBeVisible();
  expect(screen.getByText('12 people reached')).toBeVisible();
});

import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { downloadCsv } from '@/lib/csv';
import { ProgramReport } from './ProgramReport';

vi.mock('@/lib/csv', async (original) => ({
  ...(await original<typeof import('@/lib/csv')>()),
  downloadCsv: vi.fn(),
}));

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
  expect(screen.getByText('12 unique people reached')).toBeVisible();
});

it('exports program reach once on the first held date and links matrix cells to the right session', () => {
  const select = vi.fn();
  const sessions = ['01', '08', '15'].map((day, id) => ({
    id,
    name: 'School tour',
    startsAt: `2026-10-${day}T17:00:00Z`,
    endsAt: `2026-10-${day}T18:00:00Z`,
    registeredCount: 1,
    capacity: 2,
    status: 'scheduled' as const,
    heldAt: id === 0 ? null : `2026-10-${day}T18:00:00Z`,
    impactNotes: id === 1 ? 'Build, test' : null,
    engagements: id > 0 ? 21 : null,
  }));
  const marks = [1, 2, 99].map((eventId) => ({
    eventId,
    userId: 'lee',
    name: 'Lee',
    outcome: 'present' as const,
    creditedHours: 1,
    source: 'roster',
  }));
  render(
    <ProgramReport
      sessions={sessions}
      marks={marks}
      select={select}
      programId={7}
      peopleReached={18}
    />,
  );
  expect(screen.getByText('2 volunteer hours')).toBeVisible();
  expect(screen.getByText('42 engagements')).toBeVisible();
  expect(screen.getByText('18 unique people reached')).toBeVisible();
  expect(screen.getByText(/^1 unique volunteer/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Oct 15/ }));
  expect(select).toHaveBeenLastCalledWith(2);
  fireEvent.click(screen.getAllByRole('button', { name: 'Present' })[0]!);
  expect(select).toHaveBeenLastCalledWith(1);
  fireEvent.click(screen.getByRole('button', { name: 'Export impact CSV' }));
  expect(downloadCsv).toHaveBeenCalledWith('program-7-impact.csv', expect.any(String));
  const content = vi.mocked(downloadCsv).mock.calls[0]![1];
  expect(content.split('\r\n').slice(1)).toEqual([
    '"School tour","2026-10-01T17:00:00Z","false","0","0","0","0","0","","",""',
    '"School tour","2026-10-08T17:00:00Z","true","1","0","0","0","1","Build, test","21","18"',
    '"School tour","2026-10-15T17:00:00Z","true","1","0","0","0","1","","21",""',
  ]);
});

import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ProgramTotals } from './ProgramTotals';

it('counts each program once and deduplicates schools and volunteers within the current season', () => {
  const session = {
    seasonId: 1,
    programId: 1,
    status: 'scheduled' as const,
    heldAt: '2026-10-01T18:00:00Z',
  };
  const opportunities = [
    { ...session, id: 1, engagements: 10 },
    { ...session, id: 2, programId: 2, engagements: 20 },
    { ...session, id: 6 },
    { ...session, id: 3, seasonId: 2, engagements: 500 },
    { ...session, id: 4, status: 'cancelled' as const },
    { ...session, id: 5, programId: null },
  ];
  const programs = ['Oak School', 'OAK SCHOOL'].map((partnerName, i) => ({
    id: i + 1,
    partnerName,
    peopleReached: i === 0 ? 12 : 3,
    type: 'school' as const,
    firstProgram: null,
    teamNumber: null,
  }));
  const marks = opportunities.map(({ id }) => ({
    eventId: id,
    userId: 'volunteer',
    outcome: 'present' as const,
    creditedHours: 1.5,
  }));
  render(<ProgramTotals data={{ programs, marks }} view={{ opportunities, seasonId: 1 }} />);
  const metrics = within(screen.getByRole('region', { name: 'Season impact' }));
  for (const [name, total] of Object.entries({
    'Sessions held': 3,
    'Schools served': 1,
    'Unique people reached': 15,
    Engagements: 30,
    'Unique volunteers': 1,
    'Approved hours': 4.5,
  })) {
    expect(metrics.getByText(name).nextElementSibling).toHaveTextContent(String(total));
  }
});

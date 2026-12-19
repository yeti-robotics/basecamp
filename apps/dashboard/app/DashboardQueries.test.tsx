import { useQueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DashboardQueries } from './DashboardQueries';

function Probe() {
  const client = useQueryClient();
  return (
    <button type="button" onClick={() => client.setQueryData(['probe'], 'private')}>
      {client.getQueryData<string>(['probe']) ?? 'empty'}
    </button>
  );
}

it.each([
  ['other', '1', 'admin'],
  ['member', '2', 'admin'],
  ['member', '1', 'student'],
])(
  'replaces the cache on an identity, season or access change to %s / %s / %s',
  (...viewer: string[]) => {
    const tree = (key: string[]) => (
      <DashboardQueries viewer={key}>
        <Probe />
      </DashboardQueries>
    );
    const { rerender } = render(tree(['member', '1', 'admin']));
    fireEvent.click(screen.getByRole('button'));
    rerender(tree(['member', '1', 'admin']));
    expect(screen.getByRole('button')).toHaveTextContent('private');
    rerender(tree(viewer));
    expect(screen.getByRole('button')).toHaveTextContent('empty');
  },
);

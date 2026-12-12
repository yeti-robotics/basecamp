import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type MeetingPreview, SchedulePreview, SchedulePublished } from './SchedulePreview';

const preview: MeetingPreview = {
  name: 'Team practice',
  location: 'Workshop',
  meetings: [
    {
      date: '2026-11-24',
      startsAt: '2026-11-24T23:00:00.000Z',
      endsAt: '2026-11-25T02:00:00.000Z',
      period: 1,
      alreadyScheduled: true,
    },
    {
      date: '2027-01-05',
      startsAt: '2027-01-05T22:00:00.000Z',
      endsAt: '2027-01-06T01:00:00.000Z',
      period: 2,
      alreadyScheduled: false,
    },
    {
      date: '2027-01-05',
      startsAt: '2027-01-06T01:00:00.000Z',
      endsAt: '2027-01-06T02:00:00.000Z',
      period: 2,
      alreadyScheduled: false,
    },
  ],
  breaks: [
    { name: 'Winter break', startsOn: '2026-12-18', endsOn: '2027-01-04' },
    { name: 'School holiday', startsOn: '2026-11-25', endsOn: '2026-11-25' },
  ],
};

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('reviews the calendar in order with a break-only month and one marker for the schedule change', () => {
  render(
    <SchedulePreview
      preview={preview}
      pending={false}
      feedback={null}
      onPublish={vi.fn()}
      onEdit={vi.fn()}
    />,
  );

  expect(screen.getByRole('heading', { level: 1, name: 'Review meeting dates' })).toHaveFocus();
  expect(screen.getByText('Workshop')).toBeVisible();
  expect(screen.getByText('Eastern time')).toBeVisible();
  expect(screen.getByText(/Nov 24, 2026\s*–\s*Jan 5, 2027/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Publish 2 meetings' })).toBeVisible();
  expect(screen.getByText('1 already on the calendar')).toBeVisible();
  const [firstPeriod, secondPeriod] = within(
    screen.getByRole('list', { name: 'Meetings by schedule period' }),
  ).getAllByRole('listitem');
  expect(firstPeriod).toHaveTextContent(/Schedule period 1\s*1 meeting/);
  expect(secondPeriod).toHaveTextContent(/Schedule period 2\s*2 meetings/);

  const november = screen.getByText('November 2026').closest('details')!;
  const december = screen.getByText('December 2026').closest('details')!;
  const january = screen.getByText('January 2027').closest('details')!;
  expect(
    november.compareDocumentPosition(december) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(december.compareDocumentPosition(january) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(november).getByText('On calendar')).toBeVisible();
  expect(within(november).getByText('School holiday')).toBeVisible();
  expect(within(december).getByText('0 meetings')).toBeVisible();
  expect(within(december).getByText('Winter break')).toBeVisible();
  expect(screen.getAllByText('Winter break')).toHaveLength(1);
  expect(within(january).getByText('First meeting of schedule period 2')).toBeVisible();
  expect(within(january).getByText('5:00 PM – 8:00 PM')).toBeVisible();
  expect(within(january).getByText('8:00 PM – 9:00 PM')).toBeVisible();
});

it('starts later months collapsed for a long schedule and lets an admin expand them', () => {
  const meetings = Array.from({ length: 20 }, (_, index) => {
    const date = `2026-11-${String(index + 1).padStart(2, '0')}`;
    return {
      ...preview.meetings[0]!,
      date,
      startsAt: `${date}T17:00:00.000Z`,
      endsAt: `${date}T18:00:00.000Z`,
    };
  });
  render(
    <SchedulePreview
      preview={{ ...preview, meetings: [...meetings, ...preview.meetings.slice(1)] }}
      pending={false}
      feedback={null}
      onPublish={vi.fn()}
      onEdit={vi.fn()}
    />,
  );

  const november = screen.getByText('November 2026').closest('details');
  const januarySummary = screen.getByText('January 2027').closest('summary')!;
  const january = januarySummary.closest('details');
  expect(november).toHaveAttribute('open');
  expect(january).not.toHaveAttribute('open');
  expect(within(januarySummary).getByText('2 meetings')).toBeVisible();
  expect(within(januarySummary).getByText('New schedule period')).toBeVisible();
  fireEvent.click(januarySummary);
  expect(january).toHaveAttribute('open');
  expect(screen.getByText('First meeting of schedule period 2')).toBeVisible();
});

it('confirms what was published and opens the calendar on the first meeting date', () => {
  render(<SchedulePublished published={2} alreadyScheduled={1} preview={preview} />);

  expect(screen.getByRole('heading', { level: 1, name: '2 meetings published' })).toHaveFocus();
  expect(screen.getByText('Team practice')).toBeVisible();
  expect(screen.getByText('Workshop')).toBeVisible();
  expect(screen.getByText(/Nov 24, 2026\s*–\s*Jan 5, 2027/)).toBeVisible();
  expect(screen.getByText(/edit or cancel individual meetings/i)).toBeVisible();
  expect(screen.getByRole('link', { name: 'View calendar' })).toHaveAttribute(
    'href',
    '/events?date=2026-11-24',
  );
});

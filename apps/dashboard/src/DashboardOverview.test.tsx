import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { DashboardOverview } from '../app/DashboardOverview';
import type { AttendanceOverview } from '../lib/attendance';

jest.mock('sonner', () => ({ toast: { error: jest.fn(), dismiss: jest.fn() } }));
jest.mock('../app/SignOutButton', () => ({
  SignOutButton: () => <button type="button">Sign out</button>,
}));
jest.mock('../app/WebAttendance', () => ({
  WebAttendance: () => <div>Web attendance</div>,
}));
const user = { id: 'member-a', name: 'Alex Member', email: 'alex@example.com' };
const attendance: AttendanceOverview = {
  season: { id: 1, name: '2026–27' },
  hours: { meeting: 12.5, outreach: 4, total: 16.5 },
  requirements: { meeting: 10, outreach: null },
  recentActivity: [
    {
      id: 1,
      category: 'meeting',
      name: 'Robot build',
      checkedInAt: '2026-10-12T17:00:00Z',
      checkedOutAt: null,
      hours: 0,
    },
  ],
};

it('renders fetched hours, caps progress, and identifies open attendance', () => {
  render(<DashboardOverview user={user} attendance={attendance} />);
  expect(screen.getByText('16.5')).toBeInTheDocument();
  expect(screen.getByText('Robot build')).toBeInTheDocument();
  expect(screen.getByText('In progress')).toBeInTheDocument();
  expect(screen.getByRole('progressbar', { name: 'Meeting attendance progress' })).toHaveAttribute(
    'aria-valuenow',
    '100',
  );
  expect(
    screen.queryByRole('progressbar', { name: 'Outreach participation progress' }),
  ).not.toBeInTheDocument();
});

it('distinguishes API failure from empty history', () => {
  render(<DashboardOverview user={user} attendance={null} />);
  expect(screen.getByRole('status')).toHaveTextContent('Attendance could not be loaded');
  expect(toast.error).toHaveBeenCalledWith(
    'Attendance could not be loaded',
    expect.objectContaining({ id: 'attendance-unavailable' }),
  );
  expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/');
  expect(screen.queryByText('No attendance recorded this season')).not.toBeInTheDocument();
  expect(screen.queryByText('0.0')).not.toBeInTheDocument();
});

it('shows the empty state only after successfully fetching no records', () => {
  render(
    <DashboardOverview
      user={user}
      attendance={{
        ...attendance,
        hours: { meeting: 0, outreach: 0, total: 0 },
        recentActivity: [],
      }}
    />,
  );
  expect(screen.getByText('No attendance recorded this season')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('keeps progress within the accessible range for negative hours', () => {
  render(
    <DashboardOverview
      user={user}
      attendance={{ ...attendance, hours: { ...attendance.hours, meeting: -1 } }}
    />,
  );
  expect(screen.getByRole('progressbar', { name: 'Meeting attendance progress' })).toHaveAttribute(
    'aria-valuenow',
    '0',
  );
});

it('handles zero requirements without rendering an invalid progress bar', () => {
  render(
    <DashboardOverview
      user={user}
      attendance={{ ...attendance, requirements: { meeting: 0, outreach: 0 } }}
    />,
  );
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  expect(screen.getAllByText('No hours required')).toHaveLength(2);
});

it('shows completed attendance hours and a missing-season notice', () => {
  render(
    <DashboardOverview
      user={user}
      attendance={{
        ...attendance,
        season: null,
        recentActivity: [
          { ...attendance.recentActivity[0]!, checkedOutAt: '2026-10-12T19:00:00Z', hours: 2 },
        ],
      }}
    />,
  );
  expect(screen.getByText('No active season is configured yet.')).toBeInTheDocument();
  expect(screen.getByText('2.0 hrs')).toBeInTheDocument();
  expect(screen.queryByText('In progress')).not.toBeInTheDocument();
});

const progress = {
  completedMeetings: 5,
  attendedMeetings: 3,
  excusedMeetings: 1,
  missedMeetings: 1,
  completedMeetingHours: 16,
  scheduledMeetingHours: 40,
  expectedHours: { member: 10.4, leadership: 15.6 },
};

it('compares meeting hours with what is expected so far and counts meetings', () => {
  render(
    <DashboardOverview
      user={user}
      attendance={{
        ...attendance,
        requirements: { meeting: 26, outreach: 5, track: 'member' },
        progress,
      }}
    />,
  );

  expect(screen.getByRole('heading', { name: 'Meetings so far' })).toBeInTheDocument();
  expect(screen.getByText('5 finished · 16.0 hrs')).toBeInTheDocument();
  expect(screen.getByText('2.1 hrs ahead')).toBeInTheDocument();
  expect(screen.getByText('Expected by now: 10.4 hrs. You have 12.5.')).toBeInTheDocument();
  const counts = Object.fromEntries(
    ['Attended', 'Excused', 'Missed'].map((label) => [
      label,
      screen.getByText(label).nextElementSibling?.textContent,
    ]),
  );
  expect(counts).toEqual({ Attended: '3', Excused: '1', Missed: '1' });
});

it('uses the leadership target for Student Leaders and shows when they are behind', () => {
  render(
    <DashboardOverview
      user={user}
      attendance={{
        ...attendance,
        requirements: { meeting: 39, outreach: 5, track: 'leadership' },
        progress,
      }}
    />,
  );

  expect(screen.getByText('3.1 hrs behind')).toBeInTheDocument();
  expect(
    screen.getByText('Expected by now: 15.6 hrs for the leadership target. You have 12.5.'),
  ).toBeInTheDocument();
});

it('explains when no meetings have finished and hides the pace without a requirement', () => {
  render(
    <DashboardOverview
      user={user}
      attendance={{
        ...attendance,
        requirements: null,
        progress: {
          ...progress,
          completedMeetings: 0,
          attendedMeetings: 0,
          excusedMeetings: 0,
          missedMeetings: 0,
          completedMeetingHours: 0,
          expectedHours: { member: null, leadership: null },
        },
      }}
    />,
  );

  expect(screen.getByText('No meetings have finished yet this season.')).toBeInTheDocument();
  expect(screen.queryByText(/hrs (ahead|behind)/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Expected by now/)).not.toBeInTheDocument();
});

it('labels excused time in recent activity', () => {
  render(
    <DashboardOverview
      user={user}
      attendance={{
        ...attendance,
        recentActivity: [
          {
            ...attendance.recentActivity[0]!,
            status: 'excused',
            checkedOutAt: '2026-10-12T19:00:00Z',
            hours: 4,
          },
        ],
      }}
    />,
  );

  expect(screen.getByText(/Excused/)).toBeInTheDocument();
});

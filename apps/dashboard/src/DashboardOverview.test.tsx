import { render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { expect, it, vi } from 'vitest';
import { DashboardOverview } from '../app/DashboardOverview';
import type { AttendanceOverview } from '../lib/attendance';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }));
vi.mock('../app/SignOutButton', () => ({
  SignOutButton: () => <button type="button">Sign out</button>,
}));
vi.mock('../app/WebAttendance', () => ({
  WebAttendance: () => <div>Web attendance</div>,
}));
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
  render(<DashboardOverview firstName="Alex" attendance={attendance} />);
  expect(screen.getByText('16.5')).toBeInTheDocument();
  expect(screen.getByText('Robot build')).toBeInTheDocument();
  expect(screen.getByText('In progress')).toBeInTheDocument();
  expect(
    screen.getByRole('progressbar', { name: 'Season meeting target progress' }),
  ).toHaveAttribute('aria-valuenow', '100');
  expect(
    screen.queryByRole('progressbar', { name: 'Outreach participation progress' }),
  ).not.toBeInTheDocument();
});

it('distinguishes API failure from empty history', () => {
  render(<DashboardOverview firstName="Alex" attendance={null} />);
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
      firstName="Alex"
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
      firstName="Alex"
      attendance={{ ...attendance, hours: { ...attendance.hours, meeting: -1 } }}
    />,
  );
  expect(
    screen.getByRole('progressbar', { name: 'Season meeting target progress' }),
  ).toHaveAttribute('aria-valuenow', '0');
});

it('handles zero requirements without rendering an invalid progress bar', () => {
  render(
    <DashboardOverview
      firstName="Alex"
      attendance={{ ...attendance, requirements: { meeting: 0, outreach: 0 } }}
    />,
  );
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  expect(screen.getAllByText('No hours required')).toHaveLength(2);
});

it('shows completed attendance hours and a missing-season notice', () => {
  render(
    <DashboardOverview
      firstName="Alex"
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
      firstName="Alex"
      attendance={{
        ...attendance,
        requirements: { meeting: 26, outreach: 5, track: 'member' },
        progress,
      }}
    />,
  );

  expect(screen.getByRole('heading', { name: 'Meetings so far' })).toBeInTheDocument();
  expect(screen.getByText('5 finished · 16.0 hrs')).toBeInTheDocument();
  expect(screen.getByText('2.10 hrs ahead')).toBeInTheDocument();
  expect(screen.getByText('Expected by now: 10.40 hrs. You have 12.50.')).toBeInTheDocument();
  const counts = Object.fromEntries(
    ['Attended', 'Excused', 'Missed'].map((label) => [
      label,
      screen.getByText(label).nextElementSibling?.textContent,
    ]),
  );
  expect(counts).toEqual({ Attended: '3', Excused: '1', Missed: '1' });
});

it('shows a student leader the required hours to date and their shortfall to the hundredth', () => {
  render(
    <DashboardOverview
      firstName="Alex"
      attendance={{
        ...attendance,
        hours: { meeting: 13, outreach: 0, total: 13 },
        requirements: { meeting: 39, outreach: null, track: 'leadership' },
        eligibility: {
          calculatedEligible: false,
          eligible: false,
          override: null,
          results: [
            {
              metric: 'attendance',
              audience: 'leadership',
              threshold: 85,
              enabled: true,
              operator: 'gte',
              actual: 76.47,
              met: false,
            },
          ],
        },
        progress: {
          completedMeetings: 2,
          attendedMeetings: 1,
          excusedMeetings: 1,
          missedMeetings: 0,
          completedMeetingHours: 20,
          scheduledMeetingHours: 30,
          expectedHours: { member: 12.75, leadership: 14.45 },
        },
      }}
    />,
  );

  expect(screen.getByText('1.45 hrs behind')).toBeInTheDocument();
  expect(
    screen.getByText('Expected by now: 14.45 hrs for the leadership target. You have 13.00.'),
  ).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Season meeting target' })).toBeInTheDocument();
});

it('explains when no meetings have finished and hides the pace without a requirement', () => {
  render(
    <DashboardOverview
      firstName="Alex"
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
      firstName="Alex"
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

it('shows the admin decision alongside progress on the student’s active requirements', () => {
  render(
    <DashboardOverview
      firstName="Alex"
      attendance={{
        ...attendance,
        requirements: { meeting: null, outreach: 60, track: 'member' },
        eligibility: {
          calculatedEligible: false,
          eligible: true,
          override: true,
          results: [
            {
              metric: 'outreach',
              audience: 'rookie',
              threshold: 60,
              operator: 'gte',
              enabled: true,
              actual: 4,
              met: false,
            },
          ],
        },
      }}
    />,
  );
  const summary = screen.getByRole('region', { name: 'Competition eligibility' });
  expect(summary).toHaveTextContent('Eligible');
  expect(summary).toHaveTextContent('Admin override');
  expect(summary).toHaveTextContent('4 of 60 hours');
  expect(summary).toHaveTextContent('56 hours to go');
  expect(screen.queryByText('Season meeting target')).not.toBeInTheDocument();
});

it('shows one second behind when 44:59 and the 45-minute target both display as 0.75 hours', () => {
  render(
    <DashboardOverview
      firstName="Alex"
      attendance={{
        ...attendance,
        hours: { meeting: 0.75, outreach: 0, total: 0.75 },
        requirements: { meeting: null, outreach: 50, track: 'member' },
        progress: {
          ...progress,
          expectedHours: { member: 0.75, leadership: 0.85 },
          remainingSeconds: 1,
        },
      }}
    />,
  );
  expect(screen.getByText('1 second behind')).toBeVisible();
  expect(screen.queryByText(/hrs ahead/)).not.toBeInTheDocument();
});

it('labels stale activity as a missing sign-out', () => {
  render(
    <DashboardOverview
      firstName="Alex"
      attendance={{
        ...attendance,
        recentActivity: attendance.recentActivity.map((row) => ({ ...row, session: 'missing' })),
      }}
    />,
  );
  expect(screen.getByText('Missing sign-out')).toBeInTheDocument();
  expect(screen.queryByText('In progress')).not.toBeInTheDocument();
});

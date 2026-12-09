import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import { DashboardNav } from './DashboardNav';

let mockPathname = '/settings/bot';
jest.mock('next/navigation', () => ({ usePathname: () => mockPathname }));
jest.mock('./SignOutButton', () => ({ SignOutButton: () => null }));

const mentorAccess = { canView: true, canManage: true, canManageAttendance: true };

// jest.setup.ts defines a non-writable scrollIntoView stub; swap it for a mock per test.
const originalScrollIntoView = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'scrollIntoView',
);
let scrollIntoView: jest.Mock;

beforeEach(() => {
  mockPathname = '/settings/bot';
  scrollIntoView = jest.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoView,
  });
});

afterEach(() => {
  if (originalScrollIntoView) {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView);
  }
});

it('keeps every link on one scrollable row instead of wrapping', () => {
  render(<DashboardNav seasonAccess={mentorAccess} hasOwnRosterMembership />);

  const nav = screen.getByRole('navigation', { name: 'Dashboard' });
  expect(nav).toHaveClass('overflow-x-auto');
  expect(nav).not.toHaveClass('flex-wrap');
  expect(
    within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent),
  ).toEqual(['Overview', 'Events', 'Outreach', 'Attendance', 'Seasons', 'Roster', 'Settings']);
});

it('scrolls the current page link into view', () => {
  render(<DashboardNav seasonAccess={mentorAccess} hasOwnRosterMembership />);

  const current = screen.getByRole('link', { name: 'Settings' });
  expect(current).toHaveAttribute('aria-current', 'page');
  expect(scrollIntoView).toHaveBeenCalledTimes(1);
  expect(scrollIntoView.mock.contexts[0]).toBe(current);
});

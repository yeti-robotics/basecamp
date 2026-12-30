import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DashboardNav } from './DashboardNav';

let mockPathname = '/profile';
const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push }),
}));
vi.mock('./SignOutButton', () => ({ SignOutButton: () => null }));

const user = { id: 'member', name: 'Team Member', email: 'member@example.com' };
const access = {
  canView: true,
  canManage: true,
  canManageAttendance: true,
  canViewAttendance: true,
  canManageTeamSettings: true,
};

function renderRoute(pathname: string, signedIn = true) {
  mockPathname = pathname;
  return render(
    <DashboardNav user={signedIn ? user : undefined} seasonAccess={access} hasOwnRosterMembership>
      <main id="main-content">Current page</main>
    </DashboardNav>,
  );
}

it('marks the active account link and keeps page icons accessible in the desktop rail', () => {
  renderRoute('/profile');

  const toggle = screen.getByRole('button', { name: 'Toggle navigation' });
  expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute(
    'href',
    '#main-content',
  );
  expect(toggle).toHaveAttribute('aria-expanded', 'true');

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/profile');
  expect(screen.getByRole('main')).toHaveTextContent('Current page');

  fireEvent.click(screen.getByRole('button', { name: 'Membership' }));
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('link', { name: 'Roster' })).toBeVisible();
});

it.each(['/auth', '/attendance/display'])('leaves %s outside the dashboard shell', (pathname) => {
  renderRoute(pathname);
  expect(screen.queryByRole('button', { name: 'Toggle navigation' })).not.toBeInTheDocument();
  expect(screen.getByRole('main')).toHaveTextContent('Current page');
});

it('leaves signed-out transitions outside the dashboard shell', () => {
  renderRoute('/', false);
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

it('keeps the category heading fixed while its child group collapses independently', () => {
  renderRoute('/roster');
  const nav = within(screen.getByRole('navigation', { name: 'Dashboard' }));
  const membership = nav.getByRole('button', { name: 'Membership' });
  const activities = nav.getByRole('button', { name: 'Team activities' });

  fireEvent.click(membership);
  expect(nav.getByRole('group', { name: /^Team$/ })).toBeVisible();
  expect(membership).toHaveAttribute('aria-expanded', 'false');
  expect(membership).toHaveAttribute('data-active', 'true');
  expect(nav.queryByRole('link', { name: 'Roster' })).not.toBeInTheDocument();
  expect(activities).toHaveAttribute('aria-expanded', 'true');
  expect(nav.getByRole('link', { name: 'Calendar' })).toBeVisible();

  fireEvent.click(membership);
  expect(nav.getByRole('link', { name: 'Roster' })).toHaveAttribute('aria-current', 'page');
});

it('filters search results using the same permissions as the sidebar', () => {
  mockPathname = '/';
  render(
    <DashboardNav user={user} seasonAccess={null} hasOwnRosterMembership={false}>
      {null}
    </DashboardNav>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Find a page' }));
  const search = screen.getByRole('combobox', { name: 'Find a page' });
  fireEvent.change(search, { target: { value: 'disco' } });
  expect(screen.getByText('No matching pages')).toBeVisible();
  fireEvent.change(search, { target: { value: 'event' } });
  fireEvent.click(screen.getByRole('option', { name: 'Calendar' }));
  expect(push).toHaveBeenCalledWith('/events');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('clears search on dismissal and route changes while keeping group preferences', () => {
  mockPathname = '/profile';
  const navigation = () => (
    <DashboardNav user={user} seasonAccess={access} hasOwnRosterMembership>
      <main id="main-content">Current page</main>
    </DashboardNav>
  );
  const { rerender } = render(navigation());
  const search = () => screen.getByRole('combobox', { name: 'Find a page' });

  fireEvent.click(screen.getByRole('button', { name: 'Membership' }));
  fireEvent.keyDown(document, { key: 'k', metaKey: true });
  fireEvent.change(search(), { target: { value: 'events' } });
  fireEvent.keyDown(search(), { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
  expect(search()).toHaveValue('');

  fireEvent.change(search(), { target: { value: 'outreach' } });
  mockPathname = '/outreach';
  rerender(navigation());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Membership' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

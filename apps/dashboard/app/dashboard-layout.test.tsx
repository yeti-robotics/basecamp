import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import SchedulePage from './events/schedule/page';
import OutreachPage from './outreach/page';
import DiscordPage from './settings/discord/page';

vi.mock('@/lib/require-member', () => ({ requireMember: async () => ({}) }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/lib/attendance', () => ({ getAttendanceOverview: async () => null }));
vi.mock('@/lib/bot-settings', () => ({ getBotStatus: async () => null }));
vi.mock('@/lib/seasons', () => ({ getSeasons: async () => ({ status: 'unavailable' }) }));

it.each([
  ['Schedule recurring meetings', SchedulePage, /Season information could not be loaded/],
  ['Outreach', OutreachPage, /Outreach could not be loaded/],
  ['Discord', DiscordPage, /Discord settings are unavailable/],
] as const)(
  'keeps %s in the dashboard layout when data is unavailable',
  async (name, page, message) => {
    render(await page({ searchParams: Promise.resolve({}) }));
    const main = screen.getByRole('main');
    expect(main).toHaveClass('dashboard-page');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(within(main).getByRole('heading', { level: 1, name })).toBeVisible();
    expect(within(main).getByText(message)).toBeVisible();
  },
);

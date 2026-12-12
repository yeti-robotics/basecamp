import { act, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import DiscordPage from './page';

const mocks = vi.hoisted(() => ({
  member: vi.fn(),
  seasons: vi.fn(),
  admission: vi.fn(),
  oauth: vi.fn(),
  bot: vi.fn(),
}));
vi.mock('@/lib/require-member', () => ({ requireMember: mocks.member }));
vi.mock('@/lib/seasons', () => ({ getSeasons: mocks.seasons }));
vi.mock('@/lib/admission', () => ({ getAdmissionSettings: mocks.admission }));
vi.mock('@/lib/discord-oauth', () => ({ getDiscordOAuthSettings: mocks.oauth }));
vi.mock('@/lib/bot-settings', () => ({ getBotStatus: mocks.bot }));
vi.mock('./BotSettings', () => ({ BotSettings: () => <p>Bot controls</p> }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.member.mockResolvedValue({ session: { session: {} } });
  mocks.oauth.mockResolvedValue({
    clientId: '100000000000000001',
    pendingClientId: '100000000000000002',
    loadedClientId: '100000000000000001',
    pendingLoaded: false,
    activeLoaded: true,
  });
  mocks.bot.mockResolvedValue({ connection: 'off' });
  mocks.seasons.mockResolvedValue({ status: 'ok', view: { canManage: true } });
});

it('skips all protected reads without Team Admin access', async () => {
  mocks.seasons.mockResolvedValue({ status: 'ok', view: { canManage: false } });
  await act(async () => {
    renderDashboard(await DiscordPage());
  });
  expect(screen.getByRole('alert')).toHaveTextContent('Only Team Admins');
  expect(mocks.admission).not.toHaveBeenCalled();
  expect(mocks.oauth).not.toHaveBeenCalled();
  expect(mocks.bot).not.toHaveBeenCalled();
});

it('keeps authorized bot controls available but skips admission reads while impersonating', async () => {
  mocks.member.mockResolvedValue({ session: { session: { impersonatedBy: 'maintainer' } } });
  await act(async () => {
    renderDashboard(await DiscordPage());
  });
  expect(screen.getByText(/Stop impersonating/)).toBeVisible();
  expect(await screen.findByText('Bot controls')).toBeVisible();
  expect(mocks.admission).not.toHaveBeenCalled();
  expect(mocks.oauth).not.toHaveBeenCalled();
});

it('keeps the bot available during a sign-in settings outage', async () => {
  mocks.admission.mockResolvedValue({ status: 'unavailable' });
  await act(async () => {
    renderDashboard(await DiscordPage());
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in settings are unavailable');
  expect(await screen.findByText('Bot controls')).toBeVisible();
});

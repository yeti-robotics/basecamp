import type { Integration } from '@repo/contracts/integrations';
import { useQueryClient } from '@tanstack/react-query';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { IntegrationSettings } from './IntegrationSettings';

const now = Date.parse('2026-12-18T18:00:00Z');
const integration: Integration = {
  id: 1,
  name: 'Outreach sync',
  scopes: ['outreach:import'],
  createdAt: '2026-12-17T12:00:00Z',
  expiresAt: null,
  revokedAt: null,
  lastUsedAt: null,
  rotatedAt: null,
  lastSuccessAt: null,
  reportedAt: null,
  report: null,
};

afterEach(() => vi.unstubAllGlobals());

it('reveals the issued token only in local UI and refreshes the integration list', async () => {
  const token = 'synthetic-token-for-test';
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: 1, token }))
    .mockResolvedValueOnce(Response.json([{ ...integration, unexpected: token }]));
  vi.stubGlobal('fetch', request);
  let cache = () => '';
  function CacheProbe() {
    const client = useQueryClient();
    cache = () =>
      JSON.stringify([
        client
          .getQueryCache()
          .getAll()
          .map(({ state }) => state.data),
        client
          .getMutationCache()
          .getAll()
          .map(({ state }) => state.data),
      ]);
    return null;
  }
  renderDashboard(
    <>
      <IntegrationSettings initial={[]} updatedAt={now} />
      <CacheProbe />
    </>,
  );
  fireEvent.change(screen.getByLabelText('Integration name'), {
    target: { value: 'Outreach sync' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create token' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Select at least one permission.');
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Import outreach credits' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create token' }));
  expect(await screen.findByLabelText('Service token')).toHaveValue(token);
  expect(await screen.findByRole('region', { name: 'Outreach sync' })).toBeVisible();
  expect(request.mock.calls[0]?.[0]).toBe('/api/integrations/tokens');
  expect(JSON.parse(request.mock.calls[0]?.[1].body)).toEqual({
    name: 'Outreach sync',
    scopes: ['outreach:import'],
    expiresAt: null,
  });
  expect(cache()).not.toContain(token);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss token' }));
  expect(screen.queryByLabelText('Service token')).toBeNull();
});

it('confirms rotation and renders an authorization failure without the response body', async () => {
  const request = vi
    .fn()
    .mockResolvedValue(Response.json({ message: 'untrusted body' }, { status: 403 }));
  vi.stubGlobal('fetch', request);
  renderDashboard(<IntegrationSettings initial={[integration]} updatedAt={now} />);
  fireEvent.click(screen.getByRole('button', { name: 'Rotate token' }));
  const dialog = within(screen.getByRole('alertdialog'));
  expect(dialog.getByText(/will stop working immediately/)).toBeVisible();
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Rotate token' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Only Team Admins');
  expect(screen.queryByText('untrusted body')).toBeNull();
  expect(screen.queryByLabelText('Service token')).toBeNull();
});

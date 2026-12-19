import { File } from 'node:buffer';
import type { GoogleStatus } from '@repo/contracts/google';
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { GoogleSettings } from './GoogleSettings';

const connected: GoogleStatus = {
  email: 'attendance@example.test',
  spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/example/edit',
  enabled: true,
  syncing: false,
  lastSuccessAt: '2027-01-01T06:00:00Z',
  recordCount: 0,
  error: 'No edit access.',
  seasons: [{ id: 9, name: 'Winter', current: true }],
};

afterEach(() => vi.unstubAllGlobals());

it('keeps the last successful result visible after a failed export and hides controls on access loss', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
  renderDashboard(<GoogleSettings initialStatus={connected} />);
  expect(screen.getByText(/Jan 1, 2027.*1:00 AM/)).toBeVisible();
  expect(screen.getByText('0 records')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('No edit access.');
  fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
  expect(await screen.findByText(/Only Team Admins/)).toBeVisible();
  expect(screen.queryByLabelText('Spreadsheet URL')).toBeNull();
});

it('rejects malformed JSON locally without exposing key material, then accepts a replacement while paused', async () => {
  const paused = { ...connected, enabled: false, error: null };
  const save = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json(paused));
  vi.stubGlobal('fetch', save);
  renderDashboard(<GoogleSettings initialStatus={paused} />);
  const file = screen.getByLabelText('Service account JSON');
  const submit = screen.getByRole('button', { name: 'Replace connection' });
  fireEvent.change(file, { target: { files: [new File(['private-key-content'], 'bad.json')] } });
  fireEvent.click(submit);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Choose a valid service account JSON file.',
  );
  expect(save).not.toHaveBeenCalled();
  const credentials = { type: 'service_account', private_key: 'private-key-content' };
  fireEvent.change(file, {
    target: { files: [new File([JSON.stringify(credentials)], 'key.json')] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
  expect(await screen.findByText('Connection verified.')).toBeVisible();
  expect(save.mock.calls[0]?.[0]).toBe('/api/integrations/google/test');
  expect(JSON.parse(save.mock.calls[0]?.[1].body)).toEqual({
    spreadsheetUrl: connected.spreadsheetUrl,
    credentials,
  });
  fireEvent.click(submit);
  expect(await screen.findByText('Connection updated.')).toBeVisible();
  expect(JSON.parse(save.mock.calls[1]?.[1].body)).toEqual({
    spreadsheetUrl: connected.spreadsheetUrl,
    credentials,
    enabled: false,
  });
  expect(document.body).not.toHaveTextContent('private-key-content');
});

it('resyncs only the selected historical season', async () => {
  const status = {
    ...connected,
    error: null,
    seasons: [...connected.seasons, { id: 4, name: 'Fall', current: false }],
  };
  const sync = vi.fn().mockResolvedValue(Response.json({ ...status, syncing: true }));
  vi.stubGlobal('fetch', sync);
  renderDashboard(<GoogleSettings initialStatus={status} />);
  fireEvent.change(screen.getByLabelText('Season'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Resync season' }));
  expect(await screen.findByText('Syncing…')).toBeVisible();
  expect(sync.mock.calls[0]?.[0]).toBe('/api/integrations/google/sync');
  expect(JSON.parse(sync.mock.calls[0]?.[1].body)).toEqual({ seasonId: 4 });
});

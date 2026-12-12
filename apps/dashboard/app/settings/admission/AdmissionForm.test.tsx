import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { AdmissionForm } from './AdmissionForm';

const guildId = '100000000000000001';
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('retains a failed invitation for retry and refreshes only after the write succeeds', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ message: 'Unable to save invitation.' }, { status: 503 }),
    )
    .mockResolvedValueOnce(Response.json({ policy: 'invite', guildId, invitations: [] }));
  vi.stubGlobal('fetch', request);
  renderDashboard(<AdmissionForm settings={{ policy: 'invite', guildId, invitations: [] }} />);
  expect(screen.getByText(guildId)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Change server' })).toHaveAttribute(
    'href',
    '/settings/discord',
  );
  const input = screen.getByLabelText('Discord user ID');
  const submit = screen.getByRole('button', { name: 'Invite' });
  const discordId = '100000000000000019';
  fireEvent.change(input, { target: { value: discordId } });
  fireEvent.click(submit);
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to save invitation.');
  expect(input).toHaveValue(discordId);
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(input).toHaveValue('');
  expect(request).toHaveBeenLastCalledWith(
    '/api/access/admission/invitations',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ discordId }),
    }),
  );
});

it('locks the policy during save and enables invitations only after confirmed access', async () => {
  let complete!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    complete = resolve;
  });
  const request = vi.fn().mockReturnValue(pending);
  vi.stubGlobal('fetch', request);
  const { rerender } = renderDashboard(
    <AdmissionForm settings={{ policy: 'guild', guildId, invitations: [] }} />,
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Invitation only' }));
  const save = screen.getByRole('button', { name: 'Save policy' });
  expect(screen.getByRole('status')).toHaveTextContent('ends all other sessions');
  fireEvent.click(save);
  await waitFor(() => expect(save).toBeDisabled());
  expect(screen.getByRole('radio', { name: 'Discord server membership' })).toBeDisabled();
  expect(screen.queryByLabelText('Discord user ID')).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledWith(
    '/api/access/admission',
    expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ policy: 'invite' }),
    }),
  );
  const next = { policy: 'invite' as const, guildId, invitations: [] };
  complete(Response.json(next));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  rerender(<AdmissionForm settings={next} />);
  expect(screen.getByLabelText('Discord user ID')).toBeEnabled();
});

it('keeps the saved invitation policy when guild verification fails', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(Response.json({ message: 'Guild membership required.' }, { status: 403 })),
  );
  renderDashboard(<AdmissionForm settings={{ policy: 'invite', guildId, invitations: [] }} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Discord server membership' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save policy' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Guild membership required.');
  expect(screen.getByRole('radio', { name: 'Invitation only' })).toBeChecked();
  expect(screen.getByLabelText('Discord user ID')).toBeEnabled();
  expect(refresh).not.toHaveBeenCalled();
});

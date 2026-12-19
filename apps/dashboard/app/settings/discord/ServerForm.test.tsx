import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { ServerForm } from './ServerForm';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('preserves an unverified server draft and refreshes only after a confirmed save in invitation mode', async () => {
  let complete!: (response: Response) => void;
  const retry = new Promise<Response>((resolve) => {
    complete = resolve;
  });
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ message: 'Discord verification unavailable.' }, { status: 503 }),
    )
    .mockReturnValueOnce(retry);
  vi.stubGlobal('fetch', request);
  renderDashboard(<ServerForm guildId="100000000000000001" policy="invite" />);
  const input = screen.getByLabelText('Discord server ID');
  expect(input).toHaveAccessibleDescription(/ends all other sessions/);
  expect(screen.getByRole('link', { name: 'Admission settings' })).toHaveAttribute(
    'href',
    '/settings/admission',
  );
  const button = screen.getByRole('button', { name: 'Save server' });
  expect(button).toBeDisabled();
  const guildId = '100000000000000019';
  fireEvent.change(input, { target: { value: guildId } });
  fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent('Discord verification unavailable.');
  expect(input).toHaveValue(guildId);
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(input).toBeDisabled());
  expect(button).toBeDisabled();
  expect(request).toHaveBeenLastCalledWith(
    '/api/access/admission/server',
    expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ guildId }),
    }),
  );
  complete(Response.json({ policy: 'invite', guildId, invitations: [] }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

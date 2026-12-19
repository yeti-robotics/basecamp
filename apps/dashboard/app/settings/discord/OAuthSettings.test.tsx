import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { OAuthSettings } from './OAuthSettings';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const status = {
  clientId: '100000000000000001',
  pendingClientId: null,
  loadedClientId: '100000000000000001',
  pendingLoaded: false,
  activeLoaded: true,
};

it('clears the write-only secret before staging settles and suppresses reflected errors', async () => {
  let complete!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    complete = resolve;
  });
  const request = vi.fn().mockReturnValue(pending);
  vi.stubGlobal('fetch', request);
  renderDashboard(<OAuthSettings settings={status} />);
  const clientId = '100000000000000002';
  const clientSecret = 'test-secret';
  const id = screen.getByLabelText('Discord client ID');
  const secret = screen.getByLabelText('Discord client secret');
  expect(secret).toHaveAttribute('type', 'password');
  expect(secret).toHaveValue('');
  fireEvent.change(id, { target: { value: clientId } });
  fireEvent.change(secret, { target: { value: clientSecret } });
  const stage = screen.getByRole('button', { name: 'Stage credentials' });
  fireEvent.click(stage);
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      '/api/access/admission/oauth',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ clientId, clientSecret }),
      }),
    ),
  );
  expect(secret).toHaveValue('');
  expect(stage).toBeDisabled();
  complete(Response.json({ message: clientSecret }, { status: 403 }));
  expect(await screen.findByRole('alert')).not.toHaveTextContent(clientSecret);
  expect(secret).toHaveValue('');
  expect(id).toHaveValue(clientId);
  expect(refresh).not.toHaveBeenCalled();
});

it('distinguishes restart from confirmation when rotating only the secret', () => {
  const staged = { ...status, pendingClientId: status.clientId };
  const { rerender } = renderDashboard(<OAuthSettings settings={staged} />);
  expect(screen.getByRole('status')).toHaveTextContent('Restart the API');
  expect(screen.queryByLabelText('Discord client secret')).not.toBeInTheDocument();
  rerender(<OAuthSettings settings={{ ...staged, pendingLoaded: true, activeLoaded: false }} />);
  expect(screen.getByRole('status')).not.toHaveTextContent('Restart the API');
  expect(screen.getByRole('status')).toHaveTextContent('Sign in again as a Team Admin');
  expect(screen.queryByRole('button', { name: 'Stage credentials' })).not.toBeInTheDocument();
});

it.each([status.clientId, '100000000000000003'])(
  'blocks staging while the API still uses stale credentials for client %s',
  (loadedClientId) => {
    renderDashboard(
      <OAuthSettings settings={{ ...status, loadedClientId, activeLoaded: false }} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Restart the API');
    expect(screen.queryByLabelText('Discord client secret')).not.toBeInTheDocument();
  },
);

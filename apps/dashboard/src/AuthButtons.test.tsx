import { fireEvent, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderDashboard } from '@/src/render-dashboard';
import { AuthScreen } from '../app/auth/components/AuthScreen';
import { SignInForm } from '../app/auth/components/SignInForm';
import { SignOutButton } from '../app/SignOutButton';
import { authClient } from '../lib/auth-client';
import { navigateAfterAuth } from '../lib/auth-navigation';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }));
vi.mock('../lib/auth-client', () => ({
  authClient: { signIn: { social: vi.fn() }, signOut: vi.fn() },
}));
vi.mock('../lib/auth-navigation', () => ({ navigateAfterAuth: vi.fn() }));
const social = vi.mocked(authClient.signIn.social);
const signOut = vi.mocked(authClient.signOut);
const navigate = vi.mocked(navigateAfterAuth);

beforeEach(() => vi.clearAllMocks());

it('explicitly navigates to the Discord authorization URL after starting sign-in', async () => {
  social.mockResolvedValue({
    data: { url: 'https://discord.com/oauth2/authorize', redirect: false },
    error: null,
  } as Awaited<ReturnType<typeof social>>);
  renderDashboard(<SignInForm redirectUrl="/" />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with Discord' }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith('https://discord.com/oauth2/authorize'),
  );
  expect(social).toHaveBeenCalledWith({
    provider: 'discord',
    callbackURL: '/',
    errorCallbackURL: '/auth',
    disableRedirect: true,
  });
});

it('explains who can invite the Discord account after a denied sign-in', () => {
  renderDashboard(<AuthScreen authError="basecamp_invitation_required" />);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Ask a Team Admin to invite your Discord user ID',
  );
});

it('shows sign-in errors and enables retry instead of leaving the button stuck', async () => {
  social.mockResolvedValue({ data: null, error: { message: 'Discord unavailable' } } as Awaited<
    ReturnType<typeof social>
  >);
  renderDashboard(<SignInForm />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with Discord' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Discord unavailable');
  expect(toast.error).toHaveBeenCalledWith('Could not sign in', {
    description: 'Discord unavailable',
  });
  expect(screen.getByRole('button', { name: 'Sign in with Discord' })).toBeEnabled();
  expect(navigate).not.toHaveBeenCalled();
});

it('shows an error if a sign-in response has no authorization URL', async () => {
  social.mockResolvedValue({ data: null, error: null } as unknown as Awaited<
    ReturnType<typeof social>
  >);
  renderDashboard(<SignInForm />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with Discord' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be started');
  expect(navigate).not.toHaveBeenCalled();
});

it('shows navigation failures instead of silently leaving sign-in pending', async () => {
  social.mockResolvedValue({
    data: { url: 'https://discord.com/oauth2/authorize', redirect: false },
    error: null,
  } as Awaited<ReturnType<typeof social>>);
  navigate.mockImplementationOnce(() => {
    throw new Error('Navigation blocked');
  });
  renderDashboard(<SignInForm />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with Discord' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Navigation blocked');
  expect(screen.getByRole('button', { name: 'Sign in with Discord' })).toBeEnabled();
});

it('rejects external callback paths', async () => {
  social.mockResolvedValue({
    data: { url: 'https://discord.com/oauth2/authorize', redirect: false },
    error: null,
  } as Awaited<ReturnType<typeof social>>);
  renderDashboard(<SignInForm redirectUrl="/\\external.example" />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with Discord' }));
  await waitFor(() =>
    expect(social).toHaveBeenCalledWith(expect.objectContaining({ callbackURL: '/' })),
  );
});

it('redirects to the sign-in page only after successful sign-out', async () => {
  signOut.mockResolvedValue({ data: { success: true }, error: null } as Awaited<
    ReturnType<typeof signOut>
  >);
  renderDashboard(<SignOutButton />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign out of Basecamp' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/auth'));
});

it('shows sign-out errors and enables retry', async () => {
  signOut.mockResolvedValue({ data: null, error: { message: 'Sign out unavailable' } } as Awaited<
    ReturnType<typeof signOut>
  >);
  renderDashboard(<SignOutButton />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign out of Basecamp' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign out unavailable');
  expect(toast.error).toHaveBeenCalledWith('Could not sign out', {
    description: 'Sign out unavailable',
  });
  expect(screen.getByRole('button', { name: 'Sign out of Basecamp' })).toBeEnabled();
  expect(navigate).not.toHaveBeenCalled();
});

it('remembers a signed-out visitor’s mode before login', async () => {
  const set = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('cookieStore', { set });
  try {
    renderDashboard(<AuthScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    await waitFor(() =>
      expect(set).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'basecamp-mode', value: 'light', path: '/' }),
      ),
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

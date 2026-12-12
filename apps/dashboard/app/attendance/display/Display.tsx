'use client';

import { useForm } from '@tanstack/react-form';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, GalleryVerticalEnd, LogOut } from 'lucide-react';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { submitForm } from '@/lib/submit-form';
import { AttendanceQueryProvider } from '../../AttendanceQueryProvider';
import { loginDisplay, logoutDisplay } from './actions';
import { CodeDisplay } from './CodeDisplay';

const basePath = '/api/attendance-display';
const sessionKey = ['attendance-display', 'session'] as const;
const seedKey = ['attendance-display', 'seed'] as const;
const expired = 'Display session expired. Enter the password to continue.';
type DisplaySeed = { secret: string; expiresAt: number };
type DisplayProps = { authenticated: boolean; initialError?: string };

async function readSeed({ signal }: { signal: AbortSignal }): Promise<DisplaySeed | null> {
  const response = await fetch(`${basePath}/seed`, { signal, cache: 'no-store' });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('Could not load the display.');
  return response.json();
}

async function checkSession({ signal }: { signal: AbortSignal }) {
  const response = await fetch(`${basePath}/session`, {
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if (response.status === 401) return false;
  if (!response.ok) throw new Error('Could not check the display session.');
  return true;
}

function ActiveDisplay({ onLock }: { onLock: (message: string) => void }) {
  const seed = useQuery({
    queryKey: seedKey,
    queryFn: readSeed,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const session = useQuery({
    queryKey: sessionKey,
    queryFn: checkSession,
    enabled: Boolean(seed.data),
    initialData: true,
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  // Switching windows can restore focus without changing document visibility.
  const { refetch } = session;
  useEffect(() => {
    if (!seed.data) return;
    const onFocus = () => void refetch({ cancelRefetch: false });
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [seed.data, refetch]);

  const expire = useCallback(() => onLock(expired), [onLock]);
  useEffect(() => {
    if (seed.isError) onLock('Could not reach Basecamp. Try reloading the page.');
    else if (seed.data === null || !session.data) expire();
  }, [seed.isError, seed.data, session.data, expire, onLock]);

  if (!seed.data || !session.data)
    return (
      <p role="status" className="text-center text-muted-foreground">
        Checking display session…
      </p>
    );
  return (
    <CodeDisplay secret={seed.data.secret} expiresAt={seed.data.expiresAt} onExpired={expire} />
  );
}

export function Display(props: DisplayProps) {
  return (
    <AttendanceQueryProvider>
      <Monitor {...props} />
    </AttendanceQueryProvider>
  );
}

function Monitor({ authenticated: initial, initialError = '' }: DisplayProps) {
  const [unlocking, startUnlock] = useTransition();
  const [loggingOut, startLogout] = useTransition();
  const pending = unlocking || loggingOut;
  const [logoutFailed, setLogoutFailed] = useState(false);
  const [authenticated, setAuthenticated] = useState(initial);

  const [error, setError] = useState(initialError);
  const client = useQueryClient();
  const lock = useCallback(
    (message: string) => {
      void client.cancelQueries({ queryKey: seedKey });
      client.removeQueries({ queryKey: seedKey });
      client.removeQueries({ queryKey: sessionKey });
      setAuthenticated(false);
      setError(message);
    },
    [client],
  );

  function logout() {
    lock('');
    startLogout(async () => {
      try {
        await logoutDisplay();
        setLogoutFailed(false);
      } catch {
        setLogoutFailed(true);
        setError('Basecamp could not end this session. Retry log out before leaving this device.');
      }
    });
  }

  const form = useForm({
    defaultValues: { password: '' },
    onSubmit: ({ value: { password }, formApi }) => {
      if (pending) return;
      setError('');
      formApi.reset();
      startUnlock(async () => {
        try {
          const status = await loginDisplay(password);
          switch (status) {
            case 204:
              setLogoutFailed(false);
              setAuthenticated(true);
              break;
            case 409:
              setError(
                'Ask a Team Admin to set a display password in Administration → Attendance settings.',
              );
              break;
            case 401:
              setError('Incorrect display password.');
              break;
            case 429:
              setError('Too many attempts. Wait a few minutes and try again.');
              break;
            default:
              setError('Could not load the display. Try again.');
          }
        } catch {
          setError('Could not reach Basecamp. Try again.');
        }
      });
    },
  });

  return (
    <main className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex h-16 items-center justify-between border-b px-5 sm:px-8">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
            <GalleryVerticalEnd aria-hidden="true" className="size-4" />
          </span>
          <div className="flex flex-col gap-1 leading-none">
            <span className="text-sm font-medium">Basecamp</span>
            <span className="text-xs text-muted-foreground">YETI Robotics</span>
          </div>
        </div>
        {authenticated && (
          <Button
            type="button"
            variant="ghost"
            onClick={logout}
            disabled={pending}
            className="h-11 text-muted-foreground"
          >
            <LogOut aria-hidden="true" />
            Log out
          </Button>
        )}
      </header>
      <section className="flex flex-1 items-center justify-center px-5 py-5 sm:pb-[min(8dvh,5rem)] [@media(max-height:420px)]:py-2">
        {authenticated ? (
          <ActiveDisplay onLock={lock} />
        ) : (
          <Card className="w-full max-w-sm">
            <CardHeader>
              <h1 className="text-xl font-semibold tracking-tight">Unlock attendance display</h1>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitForm(form)} className="grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="display-password">Display password</Label>
                  <form.Field name="password">
                    {(field) => (
                      <Input
                        id="display-password"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(event) => field.handleChange(event.currentTarget.value)}
                        className="h-11"
                      />
                    )}
                  </form.Field>
                </div>
                {error && (
                  <Alert variant="destructive">
                    <CircleAlert aria-hidden="true" />
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
                <Button type="submit" disabled={pending} className="h-11">
                  {unlocking ? 'Unlocking…' : 'Unlock display'}
                </Button>
              </form>
              {logoutFailed && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={logout}
                  disabled={pending}
                  className="mt-3 h-11 w-full"
                >
                  {loggingOut ? 'Logging out…' : 'Retry log out'}
                </Button>
              )}
            </CardContent>
          </Card>
        )}
      </section>
    </main>
  );
}

'use client';

import { useForm } from '@tanstack/react-form';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState, useTransition } from 'react';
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
    return <p className="text-center text-white/60">Checking display session…</p>;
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
  const [pending, startTransition] = useTransition();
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
    startTransition(async () => {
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
      startTransition(async () => {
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
    <main className="relative flex min-h-svh flex-col overflow-hidden bg-[#08151c] text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(31,154,176,0.18),transparent_50%),radial-gradient(ellipse_at_bottom_right,rgba(245,184,63,0.11),transparent_45%)]"
      />
      <header className="relative flex items-center justify-between border-b border-white/10 px-6 py-5 sm:px-10">
        <div className="flex items-center gap-4">
          <div>
            <p className="text-lg font-semibold tracking-tight">YETI Basecamp</p>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-white/60">
              Facility attendance
            </p>
          </div>
        </div>
        {authenticated && (
          <button
            type="button"
            onClick={logout}
            disabled={pending}
            className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-white/75 hover:border-white/50 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
          >
            Log out
          </button>
        )}
      </header>

      <section className="relative flex flex-1 items-center justify-center px-5 py-12">
        <div className="w-full max-w-4xl">
          {authenticated ? (
            <ActiveDisplay onLock={lock} />
          ) : (
            <div className="mx-auto max-w-md rounded-3xl border border-white/15 bg-white/[0.06] p-8 shadow-2xl shadow-black/30 sm:p-10">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.26em] text-cyan-200/70">
                Facility display
              </p>
              <h1 className="mt-4 text-3xl font-semibold tracking-tight">Unlock attendance</h1>
              <p className="mt-3 text-sm leading-6 text-white/60">
                A mentor can unlock this screen for members at the facility.
              </p>
              <form onSubmit={submitForm(form)} className="mt-8 space-y-5">
                <div className="space-y-2">
                  <label
                    htmlFor="display-password"
                    className="block text-sm font-medium text-white/85"
                  >
                    Display password
                  </label>
                  <form.Field name="password">
                    {(field) => (
                      <input
                        id="display-password"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(event) => field.handleChange(event.currentTarget.value)}
                        className="w-full rounded-xl border border-white/20 bg-black/20 px-4 py-3 text-white outline-none focus:border-cyan-300"
                      />
                    )}
                  </form.Field>
                </div>
                {error && (
                  <p role="alert" className="text-sm text-amber-200">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={pending}
                  className="w-full rounded-xl bg-cyan-300 px-4 py-3 font-semibold text-[#09202a] hover:bg-cyan-200 disabled:opacity-60"
                >
                  {pending ? 'Unlocking…' : 'Unlock display'}
                </button>
              </form>
              {logoutFailed && (
                <button
                  type="button"
                  onClick={logout}
                  disabled={pending}
                  className="mt-5 w-full rounded-xl border border-white/25 px-4 py-3 font-medium text-white hover:border-white/60"
                >
                  Retry log out
                </button>
              )}
            </div>
          )}
        </div>
      </section>
      <footer className="relative px-6 pb-6 text-center font-mono text-xs uppercase tracking-[0.16em] text-white/60">
        Keep this screen inside the facility
      </footer>
    </main>
  );
}

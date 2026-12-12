'use client';

import { CircleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { attendanceDateTime } from '@/lib/absence-requests';
import { formatDuration } from '@/lib/attendance-format';

type SessionState = { checkedInAt: string | null };

function failureMessage(status: number): string {
  switch (status) {
    case 400:
      return 'Incorrect or expired code. Use the current code on the facility display.';
    case 401:
      return 'Your session has expired. Sign in to Basecamp again.';
    case 403:
      return 'An active season membership is required. Contact a Team Admin.';
    case 409:
      return 'Your attendance state changed. Refresh the status and try again.';
    case 429:
      return 'Too many attempts. Wait one minute before trying again.';
    default:
      return 'Attendance could not be updated. Try again.';
  }
}

export function WebAttendance({ className = 'mb-6' }: { className?: string }) {
  const router = useRouter();
  const [session, setSession] = useState<SessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [code, setCode] = useState('');
  const [activeSlot, setActiveSlot] = useState(0);
  const [now, setNow] = useState(0);
  const codeInput = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<{ text: string; invalidCode?: boolean } | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const requestVersion = useRef(0);
  const submitting = useRef(false);

  const refreshSession = useCallback(async (signal?: AbortSignal) => {
    const version = ++requestVersion.current;
    const isCurrent = () => version === requestVersion.current && !signal?.aborted;
    try {
      const response = await fetch('/api/attendance/session', { cache: 'no-store', signal });
      if (!response.ok) {
        if (isCurrent()) {
          setSession(null);
          setStatusError(failureMessage(response.status));
        }
        return;
      }
      const result: unknown = await response.json();
      if (!isCurrent()) return;
      if (
        typeof result !== 'object' ||
        result === null ||
        !('checkedInAt' in result) ||
        (result.checkedInAt !== null &&
          (typeof result.checkedInAt !== 'string' ||
            !Number.isFinite(Date.parse(result.checkedInAt))))
      ) {
        throw new Error('Invalid attendance status');
      }
      setSession({ checkedInAt: result.checkedInAt });
      setNow(Date.now());
      setStatusError(null);
    } catch {
      if (isCurrent()) {
        setSession(null);
        setStatusError('Attendance status is unavailable. Try again shortly.');
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refreshSession(controller.signal);
    const interval = window.setInterval(() => {
      if (!submitting.current) void refreshSession(controller.signal);
    }, 15_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [refreshSession]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !session) return;
    if (!/^[0-9]{4}$/.test(code)) {
      setError({ text: 'Enter the four digits shown on the facility display.', invalidCode: true });
      return;
    }
    submitting.current = true;
    requestVersion.current += 1;
    setPending(true);
    setMessage(null);
    setError(null);
    const signingOut = Boolean(session?.checkedInAt);
    try {
      const response = await fetch(
        signingOut ? '/api/attendance/check-out' : '/api/attendance/check-in',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        },
      );
      if (!response.ok) {
        if (response.status === 429) setCode('');
        if (response.status === 409) await refreshSession();
        setError({ text: failureMessage(response.status), invalidCode: response.status === 400 });
        if (response.status === 400) {
          codeInput.current?.focus();
          codeInput.current?.select();
        }
        return;
      }
      setCode('');
      setActiveSlot(0);
      await refreshSession();
      setMessage(signingOut ? 'You signed out.' : 'You signed in.');
      router.refresh();
    } catch {
      setError({ text: 'Attendance could not be updated. Try again.' });
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const signedIn = Boolean(session?.checkedInAt);
  const action = signedIn ? 'Sign out' : 'Sign in';
  const start = session?.checkedInAt ? new Date(session.checkedInAt) : null;
  const elapsed = start ? Math.max(0, now - start.getTime()) : 0;
  const fieldDescription = error?.invalidCode
    ? 'facility-code-help facility-code-error'
    : 'facility-code-help';

  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 className="text-base font-semibold tracking-tight">{action}</h2>
          {session && (
            <p
              role="status"
              className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium text-muted-foreground"
            >
              <span
                aria-hidden="true"
                className={
                  signedIn
                    ? 'size-1.5 rounded-full bg-emerald-500'
                    : 'size-1.5 rounded-full bg-muted-foreground'
                }
              />
              {signedIn ? 'Signed in' : 'Not signed in'}
            </p>
          )}
        </div>
        {session && (
          <CardDescription id="facility-code-help">
            Enter the code shown on the facility display.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="grid gap-3">
        {loading && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading your session…
          </p>
        )}
        {start && (
          <dl className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b pb-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Current session</dt>
              <dd>
                <time dateTime={start.toISOString()}>{attendanceDateTime.format(start)}</time> ET
              </dd>
            </div>
            <div className="text-right">
              <dt className="sr-only">Elapsed time</dt>
              <dd className="font-semibold tabular-nums">
                {elapsed < 60_000 ? '<1 min' : formatDuration(elapsed)}
              </dd>
            </div>
          </dl>
        )}
        {session && (
          <form onSubmit={(event) => void submit(event)} className="grid gap-2">
            <Label htmlFor="facility-code">Facility code</Label>
            <div className="flex flex-wrap items-center gap-3">
              <div className="group/code relative w-fit rounded-lg focus-within:outline-2 focus-within:outline-offset-3 focus-within:outline-ring">
                <input
                  ref={codeInput}
                  id="facility-code"
                  aria-describedby={fieldDescription}
                  aria-invalid={error?.invalidCode || undefined}
                  className="absolute inset-0 z-10 size-full cursor-text opacity-0"
                  inputMode="numeric"
                  autoComplete="off"
                  data-1p-ignore=""
                  data-bwignore="true"
                  value={code}
                  maxLength={4}
                  minLength={4}
                  pattern="[0-9]{4}"
                  required
                  readOnly={pending}
                  onSelect={(event) =>
                    setActiveSlot(Math.min(event.currentTarget.selectionStart ?? 0, 3))
                  }
                  onChange={(event) => {
                    const value = event.currentTarget.value.replace(/[^0-9]/g, '');
                    setCode(value);
                    setActiveSlot(Math.min(event.currentTarget.selectionStart ?? value.length, 3));
                    if (error?.invalidCode) setError(null);
                  }}
                />
                <div aria-hidden="true" className="grid grid-cols-4 gap-1.5">
                  {[0, 1, 2, 3].map((slot) => (
                    <span
                      key={slot}
                      data-active={slot === activeSlot}
                      className={`grid h-12 w-9 place-items-center rounded-lg border bg-background font-mono text-lg group-focus-within/code:data-[active=true]:border-ring sm:w-10 ${error?.invalidCode ? 'border-destructive/60' : 'border-input'}`}
                    >
                      {code[slot] ?? <span className="text-muted-foreground">–</span>}
                    </span>
                  ))}
                </div>
              </div>
              <Button
                type="submit"
                disabled={pending}
                aria-busy={pending}
                className="h-12 w-28 motion-safe:transition-colors"
              >
                {pending && <Spinner aria-hidden="true" />}
                {action}
              </Button>
            </div>
            {error && (
              <Alert
                variant="destructive"
                id="facility-code-error"
                className="border-destructive/40"
              >
                <CircleAlert aria-hidden="true" />
                <AlertDescription>{error.text}</AlertDescription>
              </Alert>
            )}
          </form>
        )}
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
        {statusError && (
          <Alert variant="destructive" className="border-destructive/40">
            <CircleAlert aria-hidden="true" />
            <AlertDescription>{statusError}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

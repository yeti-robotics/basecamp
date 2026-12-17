'use client';

import { useForm } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { attendanceDateTime } from '@/lib/absence-requests';
import { formatDuration } from '@/lib/attendance-format';
import {
  failureMessage,
  readSession,
  type SessionSnapshot,
  unavailableSession,
} from '@/lib/attendance-session';
import { submitForm } from '@/lib/submit-form';
import { useLiveQuery } from '@/lib/use-live-query';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';

function CheckInHeader({
  action,
  signedIn,
  sessionReady,
}: {
  action: string;
  signedIn: boolean;
  sessionReady: boolean;
}) {
  return (
    <CardHeader>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold tracking-tight">{action}</h2>
        {sessionReady && (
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
      {sessionReady && (
        <CardDescription id="facility-code-help">
          Enter the code shown on the facility display.
        </CardDescription>
      )}
    </CardHeader>
  );
}

function SessionDuration({ start, now }: { start: Date; now: number }) {
  const { teamZone, zoneLabel } = useTeamTimeZone();
  const elapsed = Math.max(0, now - start.getTime());
  return (
    <dl className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b pb-3 text-sm">
      <div>
        <dt className="text-xs text-muted-foreground">Current session</dt>
        <dd>
          <time dateTime={start.toISOString()}>{attendanceDateTime(teamZone).format(start)}</time>{' '}
          {zoneLabel}
        </dd>
      </div>
      <div className="text-right">
        <dt className="sr-only">Elapsed time</dt>
        <dd className="font-semibold tabular-nums">
          {elapsed < 60_000 ? '<1 min' : formatDuration(elapsed)}
        </dd>
      </div>
    </dl>
  );
}

export function WebAttendance({
  className = 'mb-6',
  initialSession,
}: {
  className?: string;
  initialSession?: SessionSnapshot;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const { queryKey, query } = useLiveQuery({
    resource: 'attendance/session',
    initialData: initialSession?.data,
    updatedAt: initialSession?.updatedAt,
    interval: 15_000,
    enabled: !pending,
    read: async (signal) =>
      readSession(await fetch('/api/attendance/session', { cache: 'no-store', signal })),
  });
  const loading = query.isPending;
  const result = query.isError || query.isPaused ? unavailableSession : query.data;
  const session = result?.session;
  const statusError = result?.error;

  const [activeSlot, setActiveSlot] = useState(0);

  const codeInput = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<{ text: string; invalidCode?: boolean } | null>(null);
  const submitting = useRef(false);
  const transition = useMutation({
    onSuccess: async ({ ok, status }) => {
      if (!ok && ![401, 403, 409].includes(status)) return;
      // Polling is disabled during a write. Reconcile the session before enabling the form.
      await query.refetch();
    },
    mutationFn: async (signingOut: boolean) => {
      // Only the direction enters mutation state. Read the code directly from the form.
      const response = await fetch(
        signingOut ? '/api/attendance/check-out' : '/api/attendance/check-in',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: codeInput.current?.value }),
        },
      );
      return { ok: response.ok, status: response.status };
    },
  });

  const form = useForm({
    defaultValues: { code: '' },
    onSubmit: async ({ value: { code }, formApi }) => {
      if (submitting.current || !session) return;
      if (!/^[0-9]{4}$/.test(code)) {
        setError({
          text: 'Enter the four digits shown on the facility display.',
          invalidCode: true,
        });
        return;
      }
      submitting.current = true;

      setPending(true);
      setMessage(null);
      setError(null);
      const signingOut = Boolean(session?.checkedInAt);
      try {
        await client.cancelQueries({ queryKey });
        const response = await transition.mutateAsync(signingOut);
        if (!response.ok) {
          if (response.status !== 400) formApi.reset();
          setError({ text: failureMessage(response.status), invalidCode: response.status === 400 });
          if (response.status === 400) {
            codeInput.current?.focus();
            codeInput.current?.select();
          }
          return;
        }
        formApi.reset();
        setActiveSlot(0);
        setMessage(signingOut ? 'You signed out.' : 'You signed in.');
        router.refresh();
      } catch {
        formApi.reset();
        setError({ text: 'Attendance could not be updated. Try again.' });
      } finally {
        submitting.current = false;
        setPending(false);
      }
    },
  });

  const signedIn = Boolean(session?.checkedInAt);
  const action = signedIn ? 'Sign out' : 'Sign in';
  const start = session?.checkedInAt ? new Date(session.checkedInAt) : null;
  const fieldDescription = error?.invalidCode
    ? 'facility-code-help facility-code-error'
    : 'facility-code-help';

  return (
    <Card className={className}>
      <CheckInHeader action={action} signedIn={signedIn} sessionReady={Boolean(session)} />
      <CardContent className="grid gap-3">
        {loading && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading your session…
          </p>
        )}
        {session?.missingSignOut && (
          <p className="text-sm text-muted-foreground">
            Your last visit is missing a sign-out. Signing in will credit that visit and start a new
            one.
          </p>
        )}
        {start && <SessionDuration start={start} now={query.dataUpdatedAt} />}
        {session && (
          <form onSubmit={submitForm(form)} className="grid gap-2">
            <Label htmlFor="facility-code">Facility code</Label>
            <div className="flex flex-wrap items-center gap-3">
              <form.Field name="code">
                {(field) => (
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
                      value={field.state.value}
                      onBlur={field.handleBlur}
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
                        field.handleChange(value);
                        setActiveSlot(
                          Math.min(event.currentTarget.selectionStart ?? value.length, 3),
                        );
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
                          {field.state.value[slot] ?? (
                            <span className="text-muted-foreground">–</span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </form.Field>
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

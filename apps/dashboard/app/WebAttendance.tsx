'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type SessionState = { checkedInAt: string | null };

function failureMessage(status: number): string {
  switch (status) {
    case 400:
      return 'Enter the current four-digit attendance code.';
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

export function WebAttendance() {
  const router = useRouter();
  const [session, setSession] = useState<SessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshSession = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch('/api/attendance/session', { cache: 'no-store', signal });
      if (!response.ok) {
        if (!signal?.aborted) setError(failureMessage(response.status));
        return;
      }
      const result: unknown = await response.json();
      if (
        typeof result !== 'object' ||
        result === null ||
        !('checkedInAt' in result) ||
        (result.checkedInAt !== null && typeof result.checkedInAt !== 'string')
      ) {
        if (!signal?.aborted) setError('Attendance status is unavailable. Reload to try again.');
        return;
      }
      if (!signal?.aborted) {
        setSession({ checkedInAt: result.checkedInAt });
        setError(null);
      }
    } catch {
      if (!signal?.aborted) setError('Attendance status is unavailable. Reload to try again.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refreshSession(controller.signal);
    const interval = window.setInterval(() => void refreshSession(controller.signal), 15_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [refreshSession]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!/^[0-9]{4}$/.test(code)) {
      setError('Enter the four digits shown on the attendance display.');
      return;
    }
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
      setCode('');
      if (!response.ok) {
        if (response.status === 409) await refreshSession();
        setError(failureMessage(response.status));
        return;
      }
      await refreshSession();
      setMessage(signingOut ? 'You are signed out.' : 'You are signed in.');
      router.refresh();
    } catch {
      setCode('');
      setError('Attendance could not be updated. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>Facility attendance</CardTitle>
        <CardDescription>
          Use the four-digit code on the facility display. The Discord bot does not need to be on.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p role="status" className="text-sm">
          {loading
            ? 'Checking your sign-in status…'
            : session?.checkedInAt
              ? 'You are currently signed in.'
              : session
                ? 'You are currently signed out.'
                : 'Your sign-in status is unavailable.'}
        </p>
        {session ? (
          <form onSubmit={(event) => void submit(event)} className="flex flex-wrap items-end gap-3">
            <div className="w-full max-w-48 space-y-2">
              <Label htmlFor="attendance-code">Attendance code</Label>
              <Input
                id="attendance-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={4}
                pattern="[0-9]{4}"
                required
                disabled={pending}
              />
            </div>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : session.checkedInAt ? 'Sign out' : 'Sign in'}
            </Button>
          </form>
        ) : null}
        {message ? (
          <p role="status" className="text-sm text-foreground">
            {message}
          </p>
        ) : null}
        {error ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  );
}

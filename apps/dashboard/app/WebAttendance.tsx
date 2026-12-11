'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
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
        (result.checkedInAt !== null && typeof result.checkedInAt !== 'string')
      ) {
        throw new Error('Invalid attendance status');
      }
      setSession({ checkedInAt: result.checkedInAt });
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
      setError('Enter the four digits shown on the attendance display.');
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
      setCode('');
      if (!response.ok) {
        if (response.status === 409) await refreshSession();
        setError(failureMessage(response.status));
        return;
      }
      await refreshSession();
      setMessage(signingOut ? 'You checked out.' : 'You checked in.');
      router.refresh();
    } catch {
      setCode('');
      setError('Attendance could not be updated. Try again.');
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>Facility attendance</CardTitle>
        <CardDescription>Enter the four-digit code shown on the facility display.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p role="status" className="text-sm">
          {loading
            ? 'Checking your attendance status…'
            : session?.checkedInAt
              ? 'You are currently checked in.'
              : session
                ? 'You are currently checked out.'
                : 'Your attendance status is unavailable.'}
        </p>
        {session ? (
          <form
            onSubmit={(event) => void submit(event)}
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <div className="w-full space-y-2 sm:max-w-48">
              <Label htmlFor="attendance-code">Attendance code</Label>
              <Input
                id="attendance-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                className="h-11 font-mono text-base tracking-widest"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={4}
                pattern="[0-9]{4}"
                required
                disabled={pending}
              />
            </div>
            <Button type="submit" disabled={pending} className="h-11 w-full sm:w-auto">
              {pending ? 'Saving…' : session.checkedInAt ? 'Check out' : 'Check in'}
            </Button>
          </form>
        ) : null}
        {message ? (
          <p role="status" className="text-sm text-foreground">
            {message}
          </p>
        ) : null}
        {error || statusError ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error ?? statusError}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  );
}

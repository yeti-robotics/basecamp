'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { navigateAfterAuth } from '@/lib/auth-navigation';

type NameProps = { firstName: string; lastName: string; editing?: boolean };

function NameForm({ firstName, lastName, editing }: NameProps) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const saveLabel = editing ? 'Save changes' : 'Save and continue';

  // The server-rendered form can appear before React attaches its submit handler.
  useEffect(() => setReady(true), []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const firstName = String(data.get('firstName') ?? '').trim();
    const lastName = String(data.get('lastName') ?? '').trim();
    if (!firstName || !lastName) {
      setError('Enter both your first and last name.');
      return;
    }
    setError('');
    setPending(true);
    try {
      const response = await fetch('/api/roster/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firstName, lastName }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        setError(typeof result.message === 'string' ? result.message : 'Could not save your name.');
        return;
      }
      const saved = (await response.json().catch(() => null)) as { preferredName?: string } | null;
      if (!saved?.preferredName) {
        setError('Could not save your name.');
        return;
      }
      if (!editing) {
        document.cookie = 'basecamp-welcome=1; Path=/; Max-Age=60; SameSite=Lax';
      }
      // Re-run the member gate with the saved profile in a fresh document.
      navigateAfterAuth('/', 'replace');
    } catch {
      setError('Could not save your name. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <Label className="grid gap-2">
        First name
        <Input
          className="h-11"
          autoComplete="given-name"
          name="firstName"
          maxLength={78}
          required
          defaultValue={firstName}
          readOnly={!ready || pending}
        />
      </Label>
      <Label className="grid gap-2">
        Last name
        <Input
          className="h-11"
          autoComplete="family-name"
          name="lastName"
          maxLength={78}
          required
          defaultValue={lastName}
          readOnly={!ready || pending}
        />
      </Label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button className="mt-1 h-11" type="submit" disabled={!ready || pending}>
        {!ready ? 'Loading form…' : pending ? 'Saving…' : saveLabel}
      </Button>
      {editing && (
        <a href="/" className="text-center text-sm text-muted-foreground underline">
          Back to dashboard
        </a>
      )}
    </form>
  );
}

export function ProfileSetup(props: NameProps) {
  const card = (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 className="text-2xl font-semibold tracking-tight">
            {props.editing ? 'Your name' : 'What should we call you?'}
          </h1>
        </CardTitle>
        <CardDescription>
          Use the first and last name you want your team to see on the roster.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <NameForm {...props} />
      </CardContent>
    </Card>
  );
  if (!props.editing) return card;
  return (
    <main id="main-content" tabIndex={-1} className="grid place-items-center px-5 py-12">
      <div className="w-full max-w-md">{card}</div>
    </main>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { typographyVariants } from '@/components/ui/typography';
import { navigateAfterAuth } from '@/lib/auth-navigation';
import { useServerMutation } from '@/lib/use-server-mutation';

type NameProps = { firstName: string; lastName: string; editing?: boolean };

function NameActions({
  editing,
  dirty,
  ready,
  pending,
}: {
  editing?: boolean;
  dirty: boolean;
  ready: boolean;
  pending: boolean;
}) {
  const saveLabel = editing ? 'Save changes' : 'Save and continue';
  return (
    <div className={editing ? 'mt-2 flex justify-end gap-2 border-t pt-4' : 'contents'}>
      {editing && dirty && (
        <Button variant="ghost" type="reset" disabled={pending}>
          Discard changes
        </Button>
      )}
      <Button
        className={editing ? undefined : 'mt-1 h-11'}
        type="submit"
        disabled={!ready || pending || (editing && !dirty)}
      >
        {!ready ? 'Loading form…' : pending ? 'Saving…' : saveLabel}
      </Button>
    </div>
  );
}

function NameForm({ firstName, lastName, editing }: NameProps) {
  const [dirty, setDirty] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const { mutate, isPending: pending } = useServerMutation({
    mutationFn: persist,
    onError: (error) => setError(error.message),
    onSuccess: () => {
      if (!editing) {
        document.cookie = 'basecamp-welcome=1; Path=/; Max-Age=60; SameSite=Lax';
      }
      // Re-run the member gate with the saved profile in a fresh document.
      navigateAfterAuth('/', 'replace');
    },
  });

  const inputHeight = editing ? 'h-10' : 'h-11';
  const readOnly = !ready || pending;

  // The server-rendered form can appear before React attaches its submit handler.
  useEffect(() => setReady(true), []);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const firstName = String(data.get('firstName') ?? '').trim();
    const lastName = String(data.get('lastName') ?? '').trim();
    if (!firstName || !lastName) {
      setError('Enter both your first and last name.');
      return;
    }
    setError('');
    mutate({ firstName, lastName });
  }

  async function persist({ firstName, lastName }: { firstName: string; lastName: string }) {
    const response = await fetch('/api/roster/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ firstName, lastName }),
    }).catch(() => {
      throw new Error('Could not save your name. Check your connection and try again.');
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(
        typeof result?.message === 'string' ? result.message : 'Could not save your name.',
      );
    }
    const saved = (await response.json().catch(() => null)) as { preferredName?: string } | null;
    if (!saved?.preferredName) {
      throw new Error('Could not save your name.');
    }
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={submit}
      onReset={() => {
        setDirty(false);
        setError('');
      }}
      onInput={(event) => {
        if (!editing) return;
        const data = new FormData(event.currentTarget);
        setDirty(
          String(data.get('firstName')).trim() !== firstName ||
            String(data.get('lastName')).trim() !== lastName,
        );
        setError('');
      }}
    >
      <div className={editing ? 'grid gap-4 sm:grid-cols-2' : 'contents'}>
        <Label className="grid gap-2">
          First name
          <Input
            className={inputHeight}
            autoComplete="given-name"
            name="firstName"
            maxLength={78}
            required
            defaultValue={firstName}
            readOnly={readOnly}
          />
        </Label>
        <Label className="grid gap-2">
          Last name
          <Input
            className={inputHeight}
            autoComplete="family-name"
            name="lastName"
            maxLength={78}
            required
            defaultValue={lastName}
            readOnly={readOnly}
          />
        </Label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <NameActions editing={editing} dirty={dirty} ready={ready} pending={pending} />
    </form>
  );
}

export function ProfileSetup(props: NameProps) {
  if (props.editing)
    return (
      <main id="main-content" tabIndex={-1} className="dashboard-page">
        <h1 className={typographyVariants({ variant: 'h2' })}>Profile</h1>
        <Card className="mt-6 max-w-4xl">
          <CardHeader className="flex items-center gap-4">
            <Avatar size="lg" aria-hidden="true">
              <AvatarFallback className="bg-yeti-blue/15 font-semibold text-yeti-blue uppercase">
                {Array.from(props.firstName)[0]}
                {Array.from(props.lastName)[0]}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 space-y-1">
              <h2 className="text-lg font-semibold wrap-anywhere">
                {props.firstName} {props.lastName}
              </h2>
              <CardDescription>Your team sees this name on the roster.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <NameForm {...props} />
          </CardContent>
        </Card>
      </main>
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 className="text-2xl font-semibold tracking-tight">What should we call you?</h1>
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
}

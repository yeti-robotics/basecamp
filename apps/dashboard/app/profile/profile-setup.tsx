'use client';

import { useForm } from '@tanstack/react-form';
import { useEffect, useState } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { typographyVariants } from '@/components/ui/typography';
import { navigateAfterAuth } from '@/lib/auth-navigation';
import { stringField, submitForm } from '@/lib/submit-form';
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

  const form = useForm({
    defaultValues: { firstName, lastName },
    onSubmit: ({ value }) => {
      if (pending) return;
      const firstName = value.firstName.trim();
      const lastName = value.lastName.trim();
      if (!firstName || !lastName) {
        setError('Enter both your first and last name.');
        return;
      }
      setError('');
      mutate({ firstName, lastName });
    },
  });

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
      onSubmitCapture={(event) => {
        // Browser autofill can update the visible name without firing a change event.
        const data = new FormData(event.currentTarget);
        for (const name of ['firstName', 'lastName'] as const) {
          const value = data.get(name);
          if (typeof value === 'string' && value !== form.getFieldValue(name)) {
            form.setFieldValue(name, value);
          }
        }
      }}
      onSubmit={submitForm(form)}
      onReset={(event) => {
        event.preventDefault();
        form.reset();
        setError('');
      }}
      onInput={() => {
        if (editing) setError('');
      }}
    >
      <div className={editing ? 'grid gap-4 sm:grid-cols-2' : 'contents'}>
        {(['firstName', 'lastName'] as const).map((name) => (
          <form.Field key={name} name={name}>
            {(field) => (
              <Label className="grid gap-2">
                {name === 'firstName' ? 'First name' : 'Last name'}
                <Input
                  {...stringField(field)}
                  className={inputHeight}
                  autoComplete={name === 'firstName' ? 'given-name' : 'family-name'}
                  maxLength={78}
                  required
                  readOnly={readOnly}
                />
              </Label>
            )}
          </form.Field>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <form.Subscribe
        selector={({ values }) =>
          values.firstName.trim() !== firstName || values.lastName.trim() !== lastName
        }
      >
        {(dirty) => <NameActions editing={editing} dirty={dirty} ready={ready} pending={pending} />}
      </form.Subscribe>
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

'use client';

import { Pencil } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { navigateAfterAuth } from '@/lib/auth-navigation';

function PreferredNameForm({
  initialName,
  onSaved,
}: {
  initialName: string;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const saveLabel = initialName ? 'Save changes' : 'Save and continue';

  // The server-rendered form can appear before React attaches its submit handler.
  useEffect(() => setReady(true), []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get('preferredName');
    setError('');
    setPending(true);
    try {
      const response = await fetch('/api/roster/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferredName: name }),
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
      if (onSaved) {
        onSaved();
        router.refresh();
      } else {
        // Re-run the member gate with the saved profile in a fresh document.
        navigateAfterAuth('/', 'replace');
      }
    } catch {
      setError('Could not save your name. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <Label className="grid gap-2">
        Preferred name
        <Input
          autoComplete="name"
          autoFocus
          name="preferredName"
          maxLength={80}
          required
          defaultValue={initialName}
          readOnly={!ready}
        />
      </Label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={!ready || pending}>
        {!ready ? 'Loading form…' : pending ? 'Saving…' : saveLabel}
      </Button>
      {initialName && !onSaved && (
        <a href="/" className="text-center text-sm text-muted-foreground underline">
          Back to dashboard
        </a>
      )}
    </form>
  );
}

export function ProfileSetup({ initialName }: { initialName: string }) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="grid place-items-center bg-background px-5 py-12"
    >
      <div className="w-full max-w-md">
        <Card>
          <CardHeader>
            <CardTitle>
              {initialName ? 'Your preferred name' : 'What should we call you?'}
            </CardTitle>
            <CardDescription>
              Share the name you use with the team so admins can identify you on the roster.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PreferredNameForm initialName={initialName} />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

export function EditPreferredName({ initialName }: { initialName: string }) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button">
          <Pencil aria-hidden="true" />
          Edit name
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Edit preferred name">
        <PreferredNameForm initialName={initialName} onSaved={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

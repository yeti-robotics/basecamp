'use client';

import type { AdmissionSettings } from '@repo/contracts/admission';
import { useForm } from '@tanstack/react-form';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { stringField, submitForm } from '@/lib/submit-form';
import { useServerMutation } from '@/lib/use-server-mutation';

async function saveServer(guildId: string) {
  const response = await fetch('/api/access/admission/server', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ guildId }),
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new Error(
      typeof failure?.message === 'string'
        ? failure.message
        : 'Could not save the server. Try again.',
    );
  }
}

export function ServerForm({ guildId, policy }: Pick<AdmissionSettings, 'guildId' | 'policy'>) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const save = useServerMutation({
    mutationFn: saveServer,
    onSuccess() {
      toast.success('Discord server saved.');
      startTransition(() => router.refresh());
    },
  });
  const busy = refreshing || save.isPending;
  const form = useForm({
    defaultValues: { guildId },
    onSubmit: ({ value }) => {
      if (!busy && value.guildId !== guildId) save.mutate(value.guildId);
    },
  });

  return (
    <Card>
      <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle>Discord OAuth</CardTitle>
          <CardDescription>
            {policy === 'guild'
              ? 'People must belong to this server to sign in.'
              : 'Admission is by invitation. Members can sign in without joining this server.'}{' '}
            <Link
              href="/settings/admission"
              className="text-foreground underline underline-offset-4"
            >
              Admission settings
            </Link>
          </CardDescription>
        </div>
        <Badge variant="outline">Configured</Badge>
      </CardHeader>
      <CardContent className="border-t pt-5">
        <form className="space-y-4" onSubmit={submitForm(form)}>
          <div className="space-y-2">
            <Label htmlFor="discord-server-id">Discord server ID</Label>
            <form.Field name="guildId">
              {(field) => (
                <Input
                  {...stringField(field)}
                  id="discord-server-id"
                  inputMode="numeric"
                  pattern="[0-9]{17,20}"
                  title="Enter a 17–20 digit Discord server ID"
                  required
                  disabled={busy}
                  aria-describedby="server-change"
                />
              )}
            </form.Field>
            <p id="server-change" className="text-sm text-muted-foreground">
              You must belong to the new server. Saving a new server ends all other sessions, even
              with invitation-only admission.
            </p>
          </div>
          <form.Subscribe selector={(state) => state.values.guildId}>
            {(draft) => (
              <Button type="submit" disabled={busy || draft === guildId || !draft}>
                {busy ? 'Saving…' : 'Save server'}
              </Button>
            )}
          </form.Subscribe>
          {save.error && (
            <p role="alert" className="text-sm text-destructive">
              {save.error.message}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

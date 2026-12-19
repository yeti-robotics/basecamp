'use client';

import type { DiscordOAuthSettings } from '@repo/contracts/admission';
import { useForm } from '@tanstack/react-form';
import { useRouter } from 'next/navigation';
import { useRef, useTransition } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useHydrated } from '@/hooks/use-hydrated';
import { stringField, submitForm } from '@/lib/submit-form';
import { useServerMutation } from '@/lib/use-server-mutation';

export function OAuthSettings({ settings }: { settings: DiscordOAuthSettings }) {
  const { clientId, loadedClientId, pendingClientId, pendingLoaded, activeLoaded } = settings;
  const restart = pendingClientId ? !pendingLoaded : !activeLoaded;
  return (
    <Card>
      <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle>Discord OAuth</CardTitle>
          <CardDescription>
            Confirmed client ID <span className="font-mono text-foreground">{clientId}</span>
          </CardDescription>
        </div>
        <Badge variant="outline">
          {restart ? 'Restart required' : pendingClientId ? 'Awaiting sign-in' : 'Configured'}
        </Badge>
      </CardHeader>
      <CardContent className="border-t pt-5">
        {pendingClientId ? (
          <div className="space-y-3">
            <p>
              Pending client ID <span className="font-mono">{pendingClientId}</span>
            </p>
            <p role="status">
              {restart && 'Restart the API to load the pending credentials. '}
              Sign in again as a Team Admin in a private browser window to confirm the change.
              Confirmation ends all other sessions.
            </p>
            <p className="text-muted-foreground">
              If sign-in fails, ask the operator to run this command from <code>apps/api</code> and
              restart the API.{' '}
              <code className="break-all">
                node scripts/recover-discord-oauth.ts discard-pending
              </code>{' '}
              If the previous secret no longer works, the operator can use <code>set</code> instead.
            </p>
          </div>
        ) : restart ? (
          <p role="status">
            The API is using outdated credentials for client ID{' '}
            <span className="font-mono">{loadedClientId}</span>. Restart the API to load the
            confirmed credentials.
          </p>
        ) : (
          <StageCredentials key={clientId} clientId={clientId} />
        )}
      </CardContent>
    </Card>
  );
}

function StageCredentials({ clientId }: { clientId: string }) {
  const ready = useHydrated();
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const secret = useRef<HTMLInputElement>(null);
  const stage = useServerMutation({
    async mutationFn(nextClientId: string) {
      // Keep the write-only secret out of mutation variables, form state and responses.
      const input = secret.current;
      if (!input?.value) throw new Error('Enter a client secret.');
      const body = JSON.stringify({ clientId: nextClientId, clientSecret: input.value });
      input.value = '';
      const response = await fetch('/api/access/admission/oauth', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      if (!response.ok) throw new Error('Unable to stage credentials.');
    },
    onSuccess() {
      startTransition(() => router.refresh());
    },
  });
  const busy = stage.isPending || refreshing;
  const form = useForm({
    defaultValues: { clientId },
    onSubmit: ({ value }) => {
      if (!busy) stage.mutate(value.clientId);
    },
  });
  return (
    <form className="space-y-4" method="post" onSubmit={submitForm(form)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="discord-client-id">Discord client ID</Label>
          <form.Field name="clientId">
            {(field) => (
              <Input
                {...stringField(field)}
                id="discord-client-id"
                inputMode="numeric"
                pattern="[0-9]{17,20}"
                title="Enter a 17–20 digit Discord client ID"
                required
                disabled={!ready || busy}
              />
            )}
          </form.Field>
        </div>
        <div className="space-y-2">
          <Label htmlFor="discord-client-secret">Discord client secret</Label>
          <Input
            id="discord-client-secret"
            ref={secret}
            type="password"
            autoComplete="new-password"
            pattern="\S{1,512}"
            title="Use up to 512 characters without whitespace"
            required
            disabled={!ready || busy}
          />
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        The secret is encrypted and cannot be viewed after saving. Restart the API after staging,
        then sign in as a Team Admin in a private window to confirm. Confirmation ends all other
        sessions.
      </p>
      <Button type="submit" disabled={!ready || busy}>
        {busy ? 'Staging…' : 'Stage credentials'}
      </Button>
      {stage.isError && (
        <p role="alert" className="text-sm text-destructive">
          Could not stage credentials. Check your access and the client ID, then enter the secret
          again.
        </p>
      )}
    </form>
  );
}

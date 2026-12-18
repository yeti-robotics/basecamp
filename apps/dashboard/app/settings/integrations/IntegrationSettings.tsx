'use client';

import type { Integration, Scope } from '@repo/contracts/integrations';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useHydrated } from '@/hooks/use-hydrated';
import { teamTimeToIso } from '@/lib/dates';
import {
  integrationAccessDenied,
  integrationScopes,
  integrationTokenPath,
  publicIntegrations,
} from '@/lib/integration-tokens';
import { dateFormatterByZone } from '@/lib/team-time-zone';
import { useLiveQuery } from '@/lib/use-live-query';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';

const dateTime = dateFormatterByZone('en-US', { dateStyle: 'medium', timeStyle: 'short' });
class AccessDenied extends Error {}

type Action =
  | { kind: 'create'; name: string; scopes: Scope[]; expiresAt: string | null }
  | { kind: 'rotate' | 'revoke'; id: number; name: string };

const scopes = Object.entries(integrationScopes) as [Scope, string][];

async function request(path: string, options: RequestInit) {
  const response = await fetch(integrationTokenPath + path, { ...options, cache: 'no-store' });
  if (response.status === 401 || response.status === 403) throw new AccessDenied();
  if (response.status === 409)
    throw new Error('The integration changed. Refresh the list and try again.');
  if (response.status === 400)
    throw new Error('Check the name, selected permissions, and expiration.');
  if (!response.ok) throw new Error('Integration settings are unavailable. Try again later.');
  return response;
}

export function IntegrationSettings({
  initial,
  updatedAt,
}: {
  initial: Integration[];
  updatedAt: number;
}) {
  const ready = useHydrated();
  const client = useQueryClient();
  const { teamZone, zoneLabel } = useTeamTimeZone();
  const [confirmation, setConfirmation] = useState<Extract<Action, { id: number }> | null>(null);
  const [secret, setSecret] = useState<{ token: string; name: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const { query, queryKey } = useLiveQuery({
    resource: 'integrations/tokens',
    initialData: initial,
    updatedAt,
    interval: 30000,
    enabled: !pending,
    read: async (signal) => publicIntegrations(await (await request('', { signal })).json()),
  });
  const write = useMutation({
    retry: false,
    mutationFn: async (action: Action) => {
      await client.cancelQueries({ queryKey });
      const response = await request(
        action.kind === 'create' ? '' : `/${action.id}/${action.kind}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            action.kind === 'create'
              ? { name: action.name, scopes: action.scopes, expiresAt: action.expiresAt }
              : {},
          ),
        },
      );
      if (action.kind !== 'revoke') {
        // Keep the one-time token local. The mutation cache receives no secret.
        const { token } = await response.json();
        if (typeof token === 'string' && token.length > 0) setSecret({ token, name: action.name });
      }
    },
    onSuccess: async (_, action) => {
      if (action.kind === 'create') form.current?.reset();
      await query.refetch();
    },
  });
  const disabled = !ready || pending || query.isError;

  async function run(action: Action) {
    if (disabled || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setFormError(null);
    setSecret(null);
    try {
      await write.mutateAsync(action);
    } catch {
      // The mutation renders a safe error without the response body.
    } finally {
      setPending(false);
      submitting.current = false;
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const chosen = scopes.filter(([scope]) => data.has(scope)).map(([scope]) => scope);
    if (!chosen.length) {
      setFormError('Select at least one permission.');
      return;
    }
    const name = String(data.get('name') ?? '').trim();
    if (!name) {
      setFormError('Enter an integration name.');
      return;
    }
    const expires = String(data.get('expires') ?? '');
    let expiresAt: string | null = null;
    if (expires) {
      try {
        expiresAt = teamTimeToIso(expires, teamZone);
        if (Date.parse(expiresAt) <= Date.now()) {
          setFormError('Choose an expiration in the future.');
          return;
        }
      } catch {
        setFormError('Choose a valid expiration for the team time zone.');
        return;
      }
    }
    void run({ kind: 'create', name, scopes: chosen, expiresAt });
  }

  if (query.error instanceof AccessDenied || write.error instanceof AccessDenied)
    return <p role="alert">{integrationAccessDenied}</p>;

  return (
    <div className="space-y-5">
      {query.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          Could not refresh the integration list.
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {secret && <OneTimeToken key={secret.name} {...secret} onDismiss={() => setSecret(null)} />}
      <Card>
        <CardHeader>
          <CardTitle>Create an integration</CardTitle>
        </CardHeader>
        <CardContent>
          <form ref={form} onSubmit={create} className="space-y-4">
            <fieldset disabled={disabled} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="integration-name">Integration name</Label>
                  <Input
                    id="integration-name"
                    name="name"
                    required
                    maxLength={100}
                    autoComplete="off"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="integration-expires">Expiration ({zoneLabel}, optional)</Label>
                  <Input id="integration-expires" name="expires" type="datetime-local" />
                </div>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Permissions</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {scopes.map(([scope, label]) => (
                    <label
                      key={scope}
                      className="flex items-center gap-2 text-sm"
                      htmlFor={`integration-${scope}`}
                    >
                      <input
                        id={`integration-${scope}`}
                        name={scope}
                        type="checkbox"
                        className="size-4 accent-primary"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Button type="submit">Create token</Button>
            </fieldset>
          </form>
        </CardContent>
      </Card>
      {pending && <p role="status">Saving integration settings…</p>}
      {(formError || write.isError) && (
        <p role="alert" className="text-destructive">
          {formError ?? write.error?.message}
        </p>
      )}
      <div className="space-y-3">
        <h2 className="text-xl font-semibold">Configured integrations</h2>
        {!query.data?.length && (
          <p className="text-muted-foreground">No integrations have been created.</p>
        )}
        {query.data?.map((integration) => (
          <IntegrationCard
            key={integration.id}
            integration={integration}
            teamZone={teamZone}
            now={query.dataUpdatedAt || updatedAt}
            disabled={disabled}
            confirm={(kind) =>
              setConfirmation({ kind, id: integration.id, name: integration.name })
            }
          />
        ))}
      </div>
      {confirmation && (
        <ConfirmDialog
          title={confirmation.kind === 'rotate' ? 'Rotate token?' : 'Revoke token?'}
          description={
            confirmation.kind === 'rotate'
              ? `The current token for ${confirmation.name} will stop working immediately. Update the service with the replacement token.`
              : `The token for ${confirmation.name} will stop working immediately. Create a new integration to restore access.`
          }
          confirmLabel={confirmation.kind === 'rotate' ? 'Rotate token' : 'Revoke token'}
          onClose={() => setConfirmation(null)}
          onConfirm={() => void run(confirmation)}
        />
      )}
    </div>
  );
}

function OneTimeToken({
  name,
  token,
  onDismiss,
}: {
  name: string;
  token: string;
  onDismiss: () => void;
}) {
  const [copy, setCopy] = useState<'copied' | 'failed' | null>(null);
  async function copyToken() {
    try {
      await navigator.clipboard.writeText(token);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Token for {name}</CardTitle>
        <CardDescription>Save this token now. Basecamp only shows it once.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Label htmlFor="integration-issued-token">Service token</Label>
        <Input
          id="integration-issued-token"
          value={token}
          readOnly
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => void copyToken()}>
            Copy token
          </Button>
          <Button type="button" variant="outline" onClick={onDismiss}>
            Dismiss token
          </Button>
        </div>
        {copy === 'copied' && <p role="status">Token copied.</p>}
        {copy === 'failed' && (
          <p role="alert">Could not copy automatically. Select and copy the token above.</p>
        )}
      </CardContent>
    </Card>
  );
}

function IntegrationCard({
  integration,
  teamZone,
  now,
  disabled,
  confirm,
}: {
  integration: Integration;
  teamZone: string;
  now: number;
  disabled: boolean;
  confirm: (kind: 'rotate' | 'revoke') => void;
}) {
  const state = integration.revokedAt
    ? 'Revoked'
    : integration.expiresAt && Date.parse(integration.expiresAt) <= now
      ? 'Expired'
      : 'Active';
  const format = dateTime(teamZone);
  const showDate = (value: string | null, missing: string) =>
    value ? format.format(new Date(value)) : missing;
  const report = integration.report;
  return (
    <section aria-labelledby={`integration-title-${integration.id}`}>
      <Card>
        <CardHeader>
          <CardTitle id={`integration-title-${integration.id}`}>
            <span className="break-words">{integration.name}</span>
          </CardTitle>
          <CardDescription>
            <Badge variant="secondary">{state}</Badge>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ul aria-label="Permissions" className="flex flex-wrap gap-2">
            {integration.scopes.map((scope) => (
              <li key={scope}>
                <Badge variant="outline">{integrationScopes[scope]}</Badge>
              </li>
            ))}
          </ul>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            {[
              ['Created', showDate(integration.createdAt, 'Unknown')],
              ['Expires', showDate(integration.expiresAt, 'No expiration')],
              ['Last used', showDate(integration.lastUsedAt, 'Never')],
              ['Last rotation', showDate(integration.rotatedAt, 'Never')],
              ['Last successful sync', showDate(integration.lastSuccessAt, 'Never')],
              ['Last report', showDate(integration.reportedAt, 'None')],
            ].map(([label, date]) => (
              <div key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{date}</dd>
              </div>
            ))}
          </dl>
          {report && (
            <div className="rounded-md border p-3 text-sm">
              <p className="font-medium">
                {
                  { ok: 'Sync succeeded', warning: 'Sync needs review', failed: 'Sync failed' }[
                    report.status
                  ]
                }
              </p>
              <p>
                {report.credits} credits · {report.pending} awaiting accounts · {report.warnings}{' '}
                warnings
              </p>
              {report.message && (
                <p className="break-words text-muted-foreground">{report.message}</p>
              )}
            </div>
          )}
          {state !== 'Revoked' && (
            <div className="flex flex-wrap gap-2">
              {state === 'Active' && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => confirm('rotate')}
                >
                  Rotate token
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={() => confirm('revoke')}
              >
                Revoke token
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

'use client';

import type { GoogleStatus } from '@repo/contracts/google';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useHydrated } from '@/hooks/use-hydrated';
import { googlePath, publicGoogleStatus } from '@/lib/google-status';
import { dateFormatterByZone } from '@/lib/team-time-zone';
import { useLiveQuery } from '@/lib/use-live-query';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';

const lastSync = dateFormatterByZone('en-US', { dateStyle: 'medium', timeStyle: 'short' });
class AccessDenied extends Error {}
type Action =
  | 'test'
  | 'connect'
  | 'toggle'
  | 'disconnect'
  | 'current'
  | 'all'
  | { seasonId: number };

async function request(path: string, init: RequestInit) {
  const response = await fetch(googlePath + path, { cache: 'no-store', ...init });
  if (response.status === 401 || response.status === 403) throw new AccessDenied();
  if (response.status === 400 || response.status === 409) {
    const { message } = await response.json();
    throw new Error(
      typeof message === 'string' ? message : 'Check the spreadsheet URL and service account.',
    );
  }
  if (!response.ok) throw new Error('Google Sheets is unavailable. Try again later.');
  return response;
}

async function write(
  action: Action,
  status: GoogleStatus,
  url: HTMLInputElement | null,
  input: HTMLInputElement | null,
) {
  function send(path: string, method: string, body?: unknown) {
    return request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
  if (action === 'disconnect') return send('', 'DELETE');
  if (action === 'toggle')
    return send('', 'PUT', { spreadsheetUrl: status.spreadsheetUrl, enabled: !status.enabled });
  if (action !== 'test' && action !== 'connect') {
    return send(
      '/sync',
      'POST',
      action === 'current' ? {} : action === 'all' ? { all: true } : action,
    );
  }

  // Read the file only here, keeping the key out of React state and mutation variables.
  const file = input?.files?.[0];
  let credentials: unknown;
  if (file) {
    try {
      credentials = JSON.parse(await file.text());
    } catch {
      throw new Error('Choose a valid service account JSON file.');
    }
  }
  const connection = { spreadsheetUrl: url?.value.trim(), credentials };
  return action === 'test'
    ? send('/test', 'POST', connection)
    : send('', 'PUT', { ...connection, enabled: !status.email || status.enabled });
}

type SettingsProps = { initialStatus: GoogleStatus; updatedAt?: number };

function useGoogleSettings({ initialStatus, updatedAt }: SettingsProps) {
  const ready = useHydrated();
  const url = useRef<HTMLInputElement>(null);
  const keyFile = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const { query, queryKey } = useLiveQuery({
    resource: 'integrations/google',
    initialData: initialStatus,
    updatedAt,
    enabled: !pending,
    interval: (data) => (data?.syncing ? 2000 : 30000),
    read: async (signal) => publicGoogleStatus(await (await request('', { signal })).json()),
  });
  const status = query.data ?? initialStatus;
  const change = useMutation({
    onMutate: () => client.cancelQueries({ queryKey }),
    mutationFn: async (action: Action) => {
      const response = await write(action, status, url.current, keyFile.current);
      return action === 'test' ? null : publicGoogleStatus(await response.json());
    },
    onSuccess(next, action) {
      if (next) client.setQueryData(queryKey, next);
      if (action === 'connect' && next) {
        if (keyFile.current) keyFile.current.value = '';
        if (url.current) url.current.value = next.spreadsheetUrl ?? '';
      }
    },
    onSettled() {
      setPending(false);
    },
  });
  const disabled = !ready || pending || status.syncing || query.isError;
  function run(action: Action) {
    if (disabled || change.isPending) return;
    setPending(true);
    change.mutate(action);
  }

  return { query, change, status, disabled, run, url, keyFile };
}

export function GoogleSettings(props: SettingsProps) {
  const { query, change, status, disabled, run, url, keyFile } = useGoogleSettings(props);
  if (query.error instanceof AccessDenied || change.error instanceof AccessDenied)
    return <p role="alert">Only Team Admins can manage Google Sheets.</p>;
  return (
    <div className="max-w-3xl space-y-5">
      {query.isError && (
        <p role="alert">
          Could not refresh Google Sheets settings.{' '}
          <Button variant="outline" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </p>
      )}
      {status.email && <AttendanceSync status={status} disabled={disabled} run={run} />}
      <Connection
        status={status}
        disabled={disabled}
        run={run}
        url={url}
        keyFile={keyFile}
        onEdit={change.reset}
      >
        {change.isPending && (
          <p role="status" className="mt-3">
            Working…
          </p>
        )}
        {status.email && change.isSuccess && change.variables === 'connect' && (
          <p role="status" className="mt-3">
            Connection updated.
          </p>
        )}
        {change.isSuccess && change.variables === 'test' && (
          <p role="status" className="mt-3">
            Connection verified.
          </p>
        )}
        {change.isError && (
          <p role="alert" className="mt-3 text-destructive">
            {change.error.message}
          </p>
        )}
      </Connection>
    </div>
  );
}

type Controls = { status: GoogleStatus; disabled: boolean; run: (action: Action) => void };

function AttendanceSync({ status, disabled, run }: Controls) {
  const { teamZone, zoneLabel } = useTeamTimeZone();
  const season = useRef<HTMLSelectElement>(null);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Attendance sync</CardTitle>
        <CardDescription>
          Daily sync is {status.enabled ? 'on' : 'off'}. It updates the current season at 3:00 AM{' '}
          {zoneLabel} and gives the previous season a final update at rollover.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div role="status" className="space-y-1">
          <p className="font-medium">Last successful sync</p>
          {status.lastSuccessAt ? (
            <p>
              {lastSync(teamZone).format(new Date(status.lastSuccessAt))} {zoneLabel} ·{' '}
              <span>
                {status.recordCount} {status.recordCount === 1 ? 'record' : 'records'}
              </span>
            </p>
          ) : (
            <p>Never</p>
          )}
          {status.syncing && <p>Syncing…</p>}
        </div>
        {status.error && (
          <p role="alert" className="text-destructive">
            {status.error}
          </p>
        )}
        <fieldset disabled={disabled} className="flex flex-wrap gap-2">
          <Button onClick={() => run('current')} disabled={!status.seasons.some((s) => s.current)}>
            Sync now
          </Button>
          <Button variant="outline" onClick={() => run('toggle')}>
            {status.enabled ? 'Disable' : 'Enable'} daily sync
          </Button>
          <Button variant="outline" onClick={() => run('all')}>
            Sync all seasons
          </Button>
        </fieldset>
        {status.seasons.length > 0 && (
          <fieldset disabled={disabled} className="flex flex-wrap items-center gap-2 border-t pt-4">
            <Label htmlFor="google-season">Season</Label>
            <select
              ref={season}
              id="google-season"
              name="season"
              className="h-9 max-w-full rounded-md border bg-background px-2"
            >
              {status.seasons.map((season) => (
                <option key={season.id} value={season.id}>
                  {season.name}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (season.current) run({ seasonId: Number(season.current.value) });
              }}
            >
              Resync season
            </Button>
          </fieldset>
        )}
      </CardContent>
    </Card>
  );
}

function Connection({
  status,
  disabled,
  run,
  url,
  keyFile,
  onEdit,
  children,
}: Controls & {
  url: React.RefObject<HTMLInputElement | null>;
  keyFile: React.RefObject<HTMLInputElement | null>;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  const { zoneLabel } = useTeamTimeZone();
  function submit(action: 'test' | 'connect') {
    if (url.current?.reportValidity() && keyFile.current?.reportValidity()) run(action);
  }
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Spreadsheet connection</CardTitle>
          <Badge variant="outline">{status.email ? 'Connected' : 'Not connected'}</Badge>
        </div>
        {status.email && <p className="break-all">{status.email}</p>}
        <CardDescription>
          Enable the Google Sheets API and share your spreadsheet with the service account email as
          an Editor. Only share it with people who can see attendance for every season.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <fieldset key={status.spreadsheetUrl} className="space-y-4" disabled={disabled}>
          <div className="space-y-2">
            <Label htmlFor="spreadsheet-url">Spreadsheet URL</Label>
            <Input
              ref={url}
              onChange={onEdit}
              type="url"
              id="spreadsheet-url"
              required
              defaultValue={status.spreadsheetUrl ?? ''}
              placeholder="https://docs.google.com/spreadsheets/d/…"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="service-account">Service account JSON</Label>
            <Input
              ref={keyFile}
              onChange={onEdit}
              type="file"
              id="service-account"
              accept=".json,application/json"
              required={!status.email}
            />
            <p className="text-muted-foreground">
              {status.email && 'Leave blank to keep the saved key. '}Saved keys cannot be viewed or
              downloaded.
            </p>
          </div>
          <p>
            Connecting a new spreadsheet exports all seasons.{' '}
            {status.email ? (
              'Your daily sync setting stays the same.'
            ) : (
              <>
                Daily sync starts at 3:00 AM {zoneLabel} for the current season, with a final update
                at rollover.
              </>
            )}
          </p>
          <p>
            Basecamp replaces the contents of each managed season tab. Keep reports and formulas on
            separate tabs with different names. Those tabs stay untouched.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => submit('test')}>
              Test connection
            </Button>
            <Button type="button" onClick={() => submit('connect')}>
              {status.email ? 'Replace connection' : 'Connect'}
            </Button>
            {status.email && (
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  if (
                    window.confirm(
                      'Disconnect Google Sheets and remove the saved key? Existing spreadsheet data will remain.',
                    )
                  )
                    run('disconnect');
                }}
              >
                Disconnect
              </Button>
            )}
          </div>
        </fieldset>

        {children}
      </CardContent>
    </Card>
  );
}

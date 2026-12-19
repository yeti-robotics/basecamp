'use client';

import { useForm } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { type BotStatus, safeBotStatus } from '@/lib/bot-status';
import { stringField, submitForm } from '@/lib/submit-form';
import { useLiveQuery } from '@/lib/use-live-query';

export type { BotStatus };

const connectionLabels: Record<BotStatus['connection'], string> = {
  off: 'Off',
  connecting: 'Connecting',
  connected: 'Connected',
  failed: 'Connection failed',
};

class BotAccessDenied extends Error {}

async function statusFrom(response: Response) {
  if (response.status === 401 || response.status === 403) throw new BotAccessDenied();
  const status = response.ok ? safeBotStatus(await response.json()) : null;
  if (!status) throw new Error('Bot status unavailable');
  return status;
}

type Change =
  | { setting: 'enabled'; enabled: boolean }
  | { setting: 'status-message'; statusMessage: string }
  | { setting: 'token' };

function useBotSettings({
  initialStatus,
  updatedAt,
}: {
  initialStatus: BotStatus;
  updatedAt?: number;
}) {
  const client = useQueryClient();
  const [enabledDraft, setEnabledDraft] = useState<boolean | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const pending = pendingCount > 0;
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [statusSaved, setStatusSaved] = useState(false);
  const pendingRequests = useRef(new Set<string>());
  const { queryKey, query } = useLiveQuery({
    resource: 'settings/bot',
    initialData: initialStatus,
    updatedAt,
    interval: 1000,
    enabled: !pending,
    read: async (signal) =>
      statusFrom(await fetch('/api/settings/bot', { cache: 'no-store', signal })),
  });
  const status = query.data ?? initialStatus;
  const messageForm = useForm({
    defaultValues: { statusMessage: status.statusMessage },
    onSubmit: ({ value }) => {
      const message = value.statusMessage.trim();
      if (message && message.length <= 128)
        save({ setting: 'status-message', statusMessage: message });
    },
  });
  const tokenForm = useForm({
    defaultValues: { token: '' },
    onSubmit: ({ value }) => {
      if (value.token.trim()) save({ setting: 'token' });
    },
  });
  const isOn = enabledDraft ?? status.desiredEnabled;
  const connection =
    enabledDraft === null ? status.connection : enabledDraft ? 'connecting' : 'off';

  const change = useMutation({
    onMutate: () => client.cancelQueries({ queryKey }),
    onSuccess(next, update) {
      client.setQueryData(queryKey, next);
      if (update.setting === 'token') setSaved(true);
      if (update.setting === 'status-message') {
        messageForm.reset({ statusMessage: next.statusMessage });
        setStatusSaved(true);
      }
    },
    onError(_, update) {
      setError(
        {
          enabled: 'The bot setting could not be updated. Try again.',
          token: 'The token could not be saved. Check the encryption key and try again.',
          'status-message': 'The status message could not be saved. Try again.',
        }[update.setting],
      );
    },
    onSettled(_data, _error, update) {
      const requests = pendingRequests.current;
      requests.delete(requestKey(update));
      setPendingCount(requests.size);
      if (!requests.size) {
        setEnabledDraft(null);
        void query.refetch();
      }
    },
    mutationFn: async ({ setting, ...values }: Change) => {
      // Keep credentials out of React Query's mutation cache, even if the request fails.
      const body = setting === 'token' ? { token: tokenForm.getFieldValue('token') } : values;
      if (setting === 'token') tokenForm.reset();
      return statusFrom(
        await fetch(`/api/settings/bot/${setting}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
  });

  function requestKey(update: Change) {
    return update.setting === 'enabled' ? `enabled:${update.enabled}` : update.setting;
  }

  function save(update: Change) {
    const key = requestKey(update);
    const requests = pendingRequests.current;
    if (requests.has(key)) return;
    requests.add(key);
    setPendingCount(requests.size);
    setError(null);
    setSaved(false);
    setStatusSaved(false);
    if (update.setting === 'enabled') setEnabledDraft(update.enabled);
    change.mutate(update);
  }

  return {
    status,
    denied: query.error instanceof BotAccessDenied,
    error,
    pending,
    messageForm,
    tokenForm,
    isOn,
    connection,
    save,
    statusSaved,
    saved,
  };
}

export function BotSettings(props: { initialStatus: BotStatus; updatedAt?: number }) {
  const {
    status,
    denied,
    error,
    pending,
    messageForm,
    tokenForm,
    isOn,
    connection,
    save,
    statusSaved,
    saved,
  } = useBotSettings(props);
  function updateEnabled(enabled: boolean) {
    return save({ setting: 'enabled', enabled });
  }

  if (denied) {
    return <p role="alert">Bot settings are unavailable. Check your access with a Team Admin.</p>;
  }

  return (
    <div className="space-y-6">
      <ConnectionCard
        isOn={isOn}
        connection={connection}
        tokenConfigured={status.tokenConfigured}
        message={status.message}
        pending={pending}
        updateEnabled={updateEnabled}
      />

      <Card>
        <CardHeader>
          <CardTitle>Status message</CardTitle>
          <CardDescription>
            Shown as the bot&apos;s Discord status. Saving updates a connected bot immediately, and
            the same message is used the next time the bot logs in.
          </CardDescription>
        </CardHeader>
        <CardContent className="border-t pt-5">
          <form className="space-y-4" onSubmit={submitForm(messageForm)}>
            <div className="space-y-2">
              <Label htmlFor="bot-status-message">Status message</Label>
              <messageForm.Field name="statusMessage">
                {(field) => (
                  <Input
                    id="bot-status-message"
                    {...stringField(field)}
                    maxLength={128}
                    disabled={pending}
                  />
                )}
              </messageForm.Field>
              <p className="text-xs text-muted-foreground">128 characters maximum.</p>
            </div>
            <messageForm.Subscribe selector={(state) => Boolean(state.values.statusMessage.trim())}>
              {(hasValue) => (
                <Button type="submit" disabled={pending || !hasValue}>
                  {pending ? 'Saving…' : 'Save status message'}
                </Button>
              )}
            </messageForm.Subscribe>
            {statusSaved ? (
              <p role="status" className="text-sm text-muted-foreground">
                Status message saved.
              </p>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Bot token</CardTitle>
          <CardDescription>
            The token is encrypted before it is stored. It cannot be viewed after saving; enter a
            replacement token to rotate it.
          </CardDescription>
        </CardHeader>
        <CardContent className="border-t pt-5">
          <form className="space-y-4" onSubmit={submitForm(tokenForm)}>
            <div className="space-y-2">
              <Label htmlFor="bot-token">Discord bot token</Label>
              <tokenForm.Field name="token" listeners={{ onUnmount: () => tokenForm.reset() }}>
                {(field) => (
                  <Input
                    id="bot-token"
                    type="password"
                    autoComplete="new-password"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.currentTarget.value)}
                    placeholder={
                      status.tokenConfigured ? 'Enter a replacement token' : 'Paste bot token'
                    }
                    disabled={pending}
                  />
                )}
              </tokenForm.Field>
              <p className="text-xs text-muted-foreground">
                {status.tokenConfigured ? 'Token saved' : 'No token saved'}
              </p>
            </div>
            <tokenForm.Subscribe selector={(state) => Boolean(state.values.token.trim())}>
              {(hasValue) => (
                <Button type="submit" disabled={pending || !hasValue}>
                  {pending ? 'Saving…' : 'Save token'}
                </Button>
              )}
            </tokenForm.Subscribe>
            {saved ? (
              <p role="status" className="text-sm text-muted-foreground">
                Token saved.
              </p>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not save changes</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

function ConnectionCard({
  isOn,
  connection,
  tokenConfigured,
  message,
  pending,
  updateEnabled,
}: {
  isOn: boolean;
  connection: BotStatus['connection'];
  tokenConfigured: boolean;
  message?: string;
  pending: boolean;
  updateEnabled: (enabled: boolean) => void;
}) {
  return (
    <Card>
      <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle>Interactive Discord bot</CardTitle>
          <CardDescription>
            Control the bot connection used for Discord commands. The Basecamp portal and API remain
            available when the bot is off.
          </CardDescription>
        </div>
        <Badge variant={connection === 'failed' ? 'destructive' : 'outline'}>
          {connectionLabels[connection]}
        </Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <Label htmlFor="bot-enabled">Bot connection</Label>
          <p className="text-sm text-muted-foreground">
            {isOn
              ? 'The bot is set to start and will reconnect after an API restart.'
              : 'The bot is disabled and will stay off after an API restart.'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground">{isOn ? 'Enabled' : 'Disabled'}</span>
          <Switch
            id="bot-enabled"
            aria-label="Enable Discord bot"
            checked={isOn}
            disabled={!tokenConfigured}
            onCheckedChange={updateEnabled}
          />
        </div>
      </CardContent>
      {connection === 'failed' && isOn ? (
        <CardContent className="border-t pt-4">
          <Alert variant="destructive">
            <AlertTitle>Discord could not connect</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              {message ?? 'Check the saved bot token and configuration, then retry.'}
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => void updateEnabled(true)}
              >
                Retry connection
              </Button>
            </AlertDescription>
          </Alert>
        </CardContent>
      ) : null}
    </Card>
  );
}

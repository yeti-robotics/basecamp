'use client';

import type { AdmissionPolicy, AdmissionSettings } from '@repo/contracts/admission';
import { useForm } from '@tanstack/react-form';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { attendanceDay, attendanceTime } from '@/lib/attendance-format';
import { stringField, submitForm } from '@/lib/submit-form';
import { useServerMutation } from '@/lib/use-server-mutation';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';

const endpoint = '/api/access/admission';
type Change =
  | { action: 'policy'; policy: AdmissionPolicy }
  | { action: 'invite' | 'revoke'; discordId: string };

async function updateAdmission(change: Change) {
  const response =
    change.action === 'revoke'
      ? await fetch(`${endpoint}/invitations/${encodeURIComponent(change.discordId)}`, {
          method: 'DELETE',
        })
      : await fetch(change.action === 'policy' ? endpoint : `${endpoint}/invitations`, {
          method: change.action === 'policy' ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            change.action === 'policy'
              ? { policy: change.policy }
              : { discordId: change.discordId },
          ),
        });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new Error(
      typeof failure?.message === 'string' ? failure.message : 'Could not save changes. Try again.',
    );
  }
}

const policies = [
  {
    value: 'guild',
    label: 'Discord server membership',
    description: 'People must belong to the team’s Discord server to sign in.',
  },
  {
    value: 'invite',
    label: 'Invitation only',
    description:
      'Invite people by Discord user ID. Once accepted, their approval carries across seasons and policy changes.',
  },
] as const;

export function AdmissionForm({ settings }: { settings: AdmissionSettings }) {
  const { teamZone, zoneLabel } = useTeamTimeZone();
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [draft, setDraft] = useState<AdmissionPolicy | null>(null);
  const policy = draft ?? settings.policy;
  const invitation = useForm({
    defaultValues: { discordId: '' },
    onSubmit: ({ value }) => {
      if (!busy && !changed) change.mutate({ action: 'invite', discordId: value.discordId });
    },
  });
  const change = useServerMutation({
    mutationFn: updateAdmission,
    onError: () => setDraft(null),
    onSuccess(_, request) {
      if (request.action === 'invite') invitation.reset();
      startTransition(() => router.refresh());
    },
  });
  const busy = refreshing || change.isPending;
  const changed = policy !== settings.policy;
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Who can sign in?</CardTitle>
          <CardDescription>
            Everyone signs in with Discord. Choose who can join the team.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <fieldset disabled={busy} className="space-y-4">
            <legend className="sr-only">Admission policy</legend>
            {policies.map(({ value, label, description }) => (
              <div key={value} className="flex items-start gap-3">
                <input
                  type="radio"
                  className="mt-0.5 size-4 accent-primary"
                  id={value}
                  name="policy"
                  checked={policy === value}
                  onChange={() => {
                    change.reset();
                    setDraft(value);
                  }}
                  aria-describedby={`${value}-description`}
                />
                <div className="space-y-1">
                  <Label htmlFor={value}>{label}</Label>
                  <p className="text-muted-foreground" id={`${value}-description`}>
                    {description}
                  </p>
                </div>
              </div>
            ))}
          </fieldset>
          <p className="text-muted-foreground">
            Discord server ID <span className="font-mono text-foreground">{settings.guildId}</span>{' '}
            <Link
              className="ml-1 text-foreground underline underline-offset-4"
              href="/settings/discord"
            >
              Change server
            </Link>
          </p>
          {changed && (
            <p role="status" className="rounded-lg border p-3">
              Switching ends all other sessions and cancels pending invitations.{' '}
              {policy === 'invite'
                ? 'You’ll be approved automatically. Invite anyone who has not already been approved, including other Team Admins.'
                : 'Basecamp will verify your Discord server membership before switching.'}
            </p>
          )}
          <Button
            type="button"
            disabled={!changed || busy}
            onClick={() => change.mutate({ action: 'policy', policy })}
          >
            Save policy
          </Button>
        </CardContent>
      </Card>

      {settings.policy === 'invite' && (
        <Card>
          <CardHeader>
            <CardTitle>Invitations</CardTitle>
            <CardDescription>
              Tell the person to sign in with the invited Discord account within seven days.
              Basecamp won’t send a message.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <form className="space-y-2" onSubmit={submitForm(invitation)}>
              <Label htmlFor="discordId">Discord user ID</Label>
              <div className="flex gap-2">
                <invitation.Field name="discordId">
                  {(field) => (
                    <Input
                      {...stringField(field)}
                      id="discordId"
                      inputMode="numeric"
                      pattern="[0-9]{17,20}"
                      title="Enter a 17–20 digit Discord user ID"
                      required
                      disabled={busy || changed}
                    />
                  )}
                </invitation.Field>
                <Button type="submit" disabled={busy || changed}>
                  Invite
                </Button>
              </div>
            </form>
            <h2 className="font-medium">Pending invitations</h2>
            {!settings.invitations.length ? (
              <p className="text-muted-foreground">No pending invitations.</p>
            ) : (
              <ul className="divide-y">
                {settings.invitations.map(({ discordId, expiresAt }) => {
                  const expiry = new Date(expiresAt);
                  return (
                    <li
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                      key={discordId}
                    >
                      <div>
                        <p className="font-mono" id={`invite-${discordId}`}>
                          {discordId}
                        </p>
                        <p className="text-muted-foreground">
                          Expires{' '}
                          <time dateTime={expiresAt}>
                            {attendanceDay(teamZone).format(expiry)} at{' '}
                            {attendanceTime(teamZone).format(expiry)} {zoneLabel}
                          </time>
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        aria-describedby={`invite-${discordId}`}
                        disabled={busy || changed}
                        onClick={() => change.mutate({ action: 'revoke', discordId })}
                      >
                        Revoke
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
      {change.isError && (
        <p role="alert" className="text-sm text-destructive">
          {change.error.message}
        </p>
      )}
    </div>
  );
}

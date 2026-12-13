'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';
import { useServerMutation } from '@/lib/use-server-mutation';

export function TimeZoneForm({ current }: { current: string }) {
  const ready = useHydrated();
  const [draft, setDraft] = useState<string | null>(null);
  const zone = draft ?? current;
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const save = useServerMutation({
    mutationFn: async (timeZone: string) => {
      const response = await fetch('/api/access/time-zone', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeZone }),
      });
      if (response.status === 409)
        throw new Error(
          'This change would leave the team without an active Team Admin. Check season assignments before trying again.',
        );
      if (!response.ok)
        throw new Error('Could not save the time zone. Check your access and try again.');
    },
    onSuccess: () =>
      startTransition(() => {
        setDraft(null);
        router.refresh();
      }),
  });
  const busy = refreshing || save.isPending;
  return (
    <form
      className="grid gap-5 rounded-xl border bg-card p-6"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(zone);
      }}
    >
      <p className="text-sm text-muted-foreground">
        This setting controls season boundaries, attendance days and scheduling for everyone.
        Existing events still happen at the same moment. Events with a venue time zone keep their
        local times.
      </p>
      <label className="grid min-w-0 gap-2 text-sm font-medium">
        Team time zone
        <select
          className="h-10 w-full min-w-0 rounded-md border bg-background px-2"
          value={zone}
          disabled={!ready || busy}
          onChange={(event) => {
            setDraft(event.target.value);
            save.reset();
          }}
        >
          {['UTC', ...Intl.supportedValuesOf('timeZone')].map((value) => (
            <option key={value} value={value}>
              {value.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
      </label>
      <Button className="justify-self-start" disabled={!ready || busy || zone === current}>
        {busy ? 'Saving…' : 'Save time zone'}
      </Button>
      {save.error && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && !busy && <p role="status">Saved team time zone.</p>}
    </form>
  );
}

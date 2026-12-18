import { useForm } from '@tanstack/react-form';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { downloadCsv, toCsv } from '@/lib/csv';
import { toLocalDateTimeInput } from '@/lib/dates';
import { type OutreachOpportunity, writeOutreach } from '@/lib/outreach';
import { stringField, submitForm } from '@/lib/submit-form';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';

import { useOutreachAction } from './queries';

function reachLabel(count: number) {
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'person' : 'people'} reached`;
}

export function StandaloneReach({
  history,
  seasonId,
  now,
}: {
  history: OutreachOpportunity[];
  seasonId: number | null;
  now: number;
}) {
  const { teamZone } = useTeamTimeZone();
  const events = history.filter(
    (e) =>
      e.seasonId === seasonId &&
      e.programId == null &&
      e.status === 'scheduled' &&
      Date.parse(e.endsAt) <= now,
  );
  if (!events.length) return null;
  const counts = events.flatMap((e) => (e.peopleReached == null ? [] : [e.peopleReached]));
  function exportReach() {
    downloadCsv(
      `standalone-reach-${seasonId}.csv`,
      toCsv([
        ['Event', 'Local date', 'People reached'],
        ...events.map((e) => [
          e.name,
          toLocalDateTimeInput(e.startsAt, 16, e.timeZone ?? teamZone).slice(0, 10),
          e.peopleReached,
        ]),
      ]),
    );
  }
  return (
    <section
      aria-label="Standalone reach"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
    >
      <div>
        <h2 className="font-semibold">Standalone events this season</h2>
        <p className="text-sm text-muted-foreground">
          {counts.length ? reachLabel(counts.reduce((a, b) => a + b, 0)) : 'No reach recorded'} ·{' '}
          {counts.length} of {events.length} events reported
        </p>
        <p className="text-xs text-muted-foreground">
          Counts include repeat visitors across events.
        </p>
      </div>
      <Button type="button" variant="outline" onClick={exportReach}>
        Export standalone reach
      </Button>
    </section>
  );
}

export function EventReach({
  event,
  onChanged,
}: {
  event: OutreachOpportunity;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const count = event.peopleReached ?? null;
  const { run, pending, error } = useOutreachAction();
  const form = useForm({
    defaultValues: { peopleReached: String(count ?? '') },
    onSubmit: ({ value }) =>
      run(async () => {
        await writeOutreach(`/${event.id}/reach`, 'PATCH', {
          peopleReached: value.peopleReached === '' ? null : Number(value.peopleReached),
          previous: count,
        });
        setEditing(false);
        onChanged();
      }),
  });
  if (!editing)
    return (
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm sm:ml-[4.25rem]">
        {count != null && <span className="font-medium">{reachLabel(count)}</span>}
        <Button
          type="button"
          variant="link"
          className="h-auto p-0"
          onClick={() => setEditing(true)}
        >
          {count == null ? 'Record reach' : 'Edit reach'}
        </Button>
      </div>
    );
  return (
    <form className="mt-3 space-y-2 rounded-lg bg-muted/40 p-3" onSubmit={submitForm(form)}>
      <div className="flex flex-wrap items-end gap-2">
        <form.Field name="peopleReached">
          {(field) => (
            <label htmlFor={`reach-${event.id}`} className="grid gap-1 text-sm font-medium">
              People reached
              <Input
                id={`reach-${event.id}`}
                type="number"
                min={0}
                max={2147483647}
                step={1}
                placeholder="Unknown"
                disabled={pending}
                {...stringField(field)}
              />
            </label>
          )}
        </form.Field>
        <Button type="submit" disabled={pending}>
          Save reach
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => {
            form.reset();
            setEditing(false);
          }}
        >
          Cancel
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Enter the audience served by this event. Leave blank if unknown.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

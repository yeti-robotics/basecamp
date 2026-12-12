import { useForm, useStore } from '@tanstack/react-form';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toLocalDateTimeInput } from '@/lib/dates';
import {
  formatOutreachDate,
  type OutreachOpportunity,
  type OutreachPerson,
  outreachBody,
  outreachRequest,
} from '@/lib/outreach';
import type { Mark } from '@/lib/programs';
import { stringField } from '@/lib/submit-form';
import { useOpportunityPanel, useOutreachAction } from './queries';

type Participant = Pick<Mark, 'userId' | 'name' | 'source' | 'outcome'> & {
  note: string | null;
  attendanceId: number | null;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  substitute?: boolean;
};

type Roll = {
  version: string;
  participants: Participant[];
  eligible: OutreachPerson[];
  impactNotes: string | null;
  held: boolean;
  history: {
    userId: string;
    actorName: string | null;
    before: Pick<Participant, 'outcome' | 'note'> | null;
    after: Pick<Participant, 'outcome' | 'note'> | null;
    reason: string | null;
    createdAt: string;
  }[];
};

type Props = {
  session: OutreachOpportunity;
  ended: boolean;
  onSaved: () => Promise<void>;
};

export function RollCall({ session, ended, onSaved }: Props) {
  const query = useOpportunityPanel<Roll>(session.id, 'roll');
  const roll = query.data;
  const { run, pending, error } = useOutreachAction();
  const [saved, setSaved] = useState(false);

  function save(payload: object) {
    setSaved(false);
    run(async () => {
      await outreachRequest(`/${session.id}/roll`, outreachBody('PUT', payload));
      setSaved(true);
      await onSaved();
      return { events: [session.id], records: roll?.participants.map((row) => row.attendanceId) };
    });
  }

  return (
    <section aria-label="Roll call" className="space-y-3 rounded-xl border bg-card p-3 sm:p-5">
      {query.isPending && <p role="status">Loading attendance…</p>}
      {query.error && (
        <p role="alert">
          {saved
            ? 'Attendance saved, but the updated roll could not be loaded.'
            : query.error.message}{' '}
          <Button onClick={() => void query.refetch()}>Retry roll</Button>
        </p>
      )}
      {roll && !query.isError && (
        <RollEditor
          key={roll.version}
          roll={roll}
          session={session}
          ended={ended}
          pending={pending}
          save={save}
          onEdit={() => setSaved(false)}
        />
      )}
      {saved && (
        <p role="status" className="font-medium">
          Attendance saved.
        </p>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {roll && !query.isError && roll.history.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">Attendance history</summary>
          <ol className="mt-2 divide-y">
            {roll.history.map((entry) => (
              <li key={entry.createdAt + entry.userId} className="space-y-1 break-words py-2">
                <p>
                  {roll.participants.find((p) => p.userId === entry.userId)?.name ??
                    'Former member'}{' '}
                  · {entry.before?.outcome ?? 'unmarked'} → {entry.after?.outcome ?? 'unmarked'}
                </p>
                <p className="text-muted-foreground">
                  {formatOutreachDate(entry.createdAt)} ET ·{' '}
                  {entry.actorName ?? 'Former staff member'}
                  {entry.reason && ` · ${entry.reason}`}
                </p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

type EditorProps = Pick<Props, 'session' | 'ended'> & {
  roll: Roll;
  pending: boolean;
  save: (payload: object) => void;
  onEdit: () => void;
};

function RollEditor({ roll, session, ended, pending, save, onEdit }: EditorProps) {
  const originals = new Map(roll.participants.map((r) => [r.userId, r]));
  const form = useForm({
    defaultValues: {
      rows: roll.participants,
      substitute: '',
      held: roll.held,
      impactNotes: roll.impactNotes ?? '',
      reason: '',
    },
    onSubmitMeta: { approve: false },
    onSubmit: ({ value, meta: { approve } }) => {
      const marks = value.rows
        .filter((row) => {
          const original = originals.get(row.userId);
          return (
            !original ||
            row.outcome !== original.outcome ||
            row.note !== original.note ||
            (approve && row.outcome === 'present')
          );
        })
        .map((row) => ({
          userId: row.userId,
          outcome: row.outcome,
          note: row.note,
          substitute: row.substitute,
          ...(approve && row.outcome === 'present'
            ? {
                checkedInAt: row.checkedInAt ?? session.startsAt,
                checkedOutAt: row.checkedOutAt ?? session.endsAt,
              }
            : {}),
        }));
      void save({
        marks,
        approve,
        version: roll.version,
        reason: value.reason,
        ...(ended
          ? {
              held: value.held,
              impactNotes: value.held ? value.impactNotes : null,
            }
          : {}),
      });
    },
  });
  const { rows, held, substitute } = useStore(form.store, (state) => state.values);
  const present = rows.filter((r) => r.outcome === 'present');
  const revoking = rows.filter((r) => r.attendanceId && r.outcome !== 'present');
  const changingTimes = present.some(
    (row) =>
      row.checkedInAt !== (originals.get(row.userId)?.checkedInAt ?? null) ||
      row.checkedOutAt !== (originals.get(row.userId)?.checkedOutAt ?? null),
  );
  const eligible = roll.eligible.filter((person) => !rows.some((r) => r.userId === person.id));

  function update(userId: string, patch: Partial<Participant>) {
    onEdit();
    form.setFieldValue(
      'rows',
      rows.map((r) => (r.userId === userId ? { ...r, ...patch } : r)),
    );
  }

  function addSubstitute() {
    const person = eligible.find((p) => p.id === substitute);
    if (!person) return;
    onEdit();
    form.setFieldValue('rows', [
      ...rows,
      {
        userId: person.id,
        name: person.name,
        source: 'substitute',
        outcome: null,
        note: null,
        attendanceId: null,
        checkedInAt: null,
        checkedOutAt: null,
        substitute: true,
      },
    ]);
    form.setFieldValue('substitute', '');
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const approve =
          (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'approve';
        void form.handleSubmit({ approve });
      }}
      onChange={onEdit}
    >
      <fieldset disabled={pending} className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold">
              {present.length} of {rows.length} present
            </h3>
            <p className="text-muted-foreground">
              {rows.filter((row) => !row.outcome).length} unmarked · {session.location}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={!rows.some((r) => !r.outcome)}
            onClick={() => {
              onEdit();
              form.setFieldValue(
                'rows',
                rows.map((r) => (r.outcome ? r : { ...r, outcome: 'present' })),
              );
            }}
          >
            Mark all present
          </Button>
        </div>
        <p className="text-muted-foreground">
          Mark all fills unmarked names only. Select a mark again to clear it.
        </p>
        <ul className="divide-y border-y">
          {rows.map((row) => (
            <li key={row.userId} className="py-3">
              <fieldset aria-label={row.name} className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="break-words font-medium">
                    {row.name}
                    {row.source === 'substitute' && (
                      <span className="text-muted-foreground"> · Substitute</span>
                    )}
                    {row.attendanceId && (
                      <span className="text-muted-foreground"> · Hours approved</span>
                    )}
                  </div>
                  <div className="grid w-full grid-cols-3 gap-1 sm:w-auto">
                    {(['present', 'absent', 'excused'] as const).map((outcome) => (
                      <Button
                        key={outcome}
                        type="button"
                        className="h-10 px-1 sm:px-3"
                        aria-pressed={row.outcome === outcome}
                        variant={row.outcome === outcome ? 'default' : 'outline'}
                        onClick={() =>
                          update(row.userId, { outcome: row.outcome === outcome ? null : outcome })
                        }
                      >
                        {outcome.charAt(0).toUpperCase() + outcome.slice(1)}
                      </Button>
                    ))}
                  </div>
                </div>
                {row.substitute && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() =>
                      form.setFieldValue(
                        'rows',
                        rows.filter((r) => r !== row),
                      )
                    }
                  >
                    Remove substitute
                  </Button>
                )}
                <details>
                  <summary className="cursor-pointer text-muted-foreground">
                    {ended && row.outcome === 'present' ? 'Times and note' : 'Attendance note'}
                  </summary>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {ended && row.outcome === 'present' && (
                      <>
                        <label className="grid min-w-0 gap-1" htmlFor={`roll-0-${row.userId}`}>
                          Actual start (local)
                          <Input
                            id={`roll-0-${row.userId}`}
                            type="datetime-local"
                            step={0.001}
                            required
                            defaultValue={toLocalDateTimeInput(
                              row.checkedInAt ?? session.startsAt,
                              23,
                            )}
                            onChange={(e) =>
                              update(row.userId, {
                                checkedInAt: e.target.value
                                  ? new Date(e.target.value).toISOString()
                                  : null,
                              })
                            }
                          />
                        </label>
                        <label className="grid min-w-0 gap-1" htmlFor={`roll-1-${row.userId}`}>
                          Actual end (local)
                          <Input
                            id={`roll-1-${row.userId}`}
                            type="datetime-local"
                            step={0.001}
                            required
                            defaultValue={toLocalDateTimeInput(
                              row.checkedOutAt ?? session.endsAt,
                              23,
                            )}
                            onChange={(e) =>
                              update(row.userId, {
                                checkedOutAt: e.target.value
                                  ? new Date(e.target.value).toISOString()
                                  : null,
                              })
                            }
                          />
                        </label>
                      </>
                    )}
                    <label className="grid gap-1 sm:col-span-2" htmlFor={`roll-2-${row.userId}`}>
                      Note
                      <Input
                        id={`roll-2-${row.userId}`}
                        maxLength={500}
                        value={row.note ?? ''}
                        onChange={(e) => update(row.userId, { note: e.target.value || null })}
                      />
                    </label>
                  </div>
                </details>
              </fieldset>
            </li>
          ))}
        </ul>
        {eligible.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <form.Field name="substitute">
              {(input) => (
                <label className="grid min-w-0 gap-1">
                  Substitute student
                  <select
                    className="h-9 min-w-0 rounded-lg border bg-background px-2"
                    {...stringField(input)}
                  >
                    <option value="">Choose student</option>
                    {eligible.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </form.Field>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={!substitute}
              onClick={addSubstitute}
            >
              Add substitute
            </Button>
          </div>
        )}
        {ended && (
          <>
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={held}
                onChange={(e) => {
                  form.setFieldValue('held', e.target.checked);
                  if (!e.target.checked) form.resetField('impactNotes');
                }}
              />
              Session held
            </label>
            {!held && roll.held && roll.impactNotes && (
              <p role="alert" className="font-medium text-destructive">
                Saving will clear impact notes for this session.
              </p>
            )}
            {held && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 sm:col-span-2" htmlFor="roll-4">
                  Impact notes
                  <form.Field name="impactNotes">
                    {(input) => <Input id="roll-4" {...stringField(input)} maxLength={2000} />}
                  </form.Field>
                </label>
              </div>
            )}
          </>
        )}
        <form.Field name="reason">
          {(input) => (
            <label className="grid gap-1" htmlFor="roll-5">
              Reason for changes
              <Input
                id="roll-5"
                {...stringField(input)}
                placeholder="Required for corrections"
                maxLength={500}
              />
            </label>
          )}
        </form.Field>
        {revoking.length > 0 && (
          <p role="alert" className="font-medium text-destructive">
            Saving will reverse approved hours for {revoking.map((r) => r.name).join(', ')}.
          </p>
        )}
        <p className="text-muted-foreground">
          {ended
            ? `Approving confirms participation for ${present.length} present volunteers from ${formatOutreachDate(session.startsAt)} to ${formatOutreachDate(session.endsAt)} ET, except for individual time adjustments.`
            : 'Hours can be approved after the session ends.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" type="submit" disabled={changingTimes}>
            Save attendance
          </Button>
          {ended && (
            <Button type="submit" value="approve" disabled={!present.length}>
              Save and approve hours
            </Button>
          )}
        </div>
      </fieldset>
    </form>
  );
}

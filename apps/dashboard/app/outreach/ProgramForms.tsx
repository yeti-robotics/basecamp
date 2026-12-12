import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/input';
import { type OutreachPerson, outreachBody, outreachRequest } from '@/lib/outreach';
import type { Membership, Program, ProgramsView } from '@/lib/programs';

export const selectStyle =
  'h-9 min-w-0 w-full rounded-lg border border-input bg-background px-2 text-sm';
export const fieldStyle = 'grid min-w-0 gap-1.5 text-sm font-medium';
export const panelStyle = 'space-y-4 rounded-xl border bg-card p-4 sm:p-5';

export function useProgramAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>) {
    setPending(true);
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save changes.');
    } finally {
      setPending(false);
    }
  }
  return {
    pending,
    run,
    alert: error && (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    ),
  };
}

export function PersonSelect({
  people,
  initial,
  label,
  name,
  required = false,
}: {
  people: OutreachPerson[];
  initial?: string | null;
  label: string;
  name: string;
  required?: boolean;
}) {
  return (
    <label className={fieldStyle}>
      {label}
      <select
        aria-label={label}
        className={selectStyle}
        name={name}
        defaultValue={initial ?? ''}
        required={required}
      >
        <option value="">{required ? 'Choose a student' : 'Unassigned'}</option>
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ProgramForm({
  program,
  supervisors,
  close,
  saved,
}: {
  program?: Program;
  supervisors: OutreachPerson[];
  close: () => void;
  saved: (id: number) => Promise<void>;
}) {
  const { pending, run, alert } = useProgramAction();
  const [type, setType] = useState<string>(program?.type ?? 'school');
  return (
    <form
      className={panelStyle}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void run(async () => {
          const result = await outreachRequest<{ id: number }>(
            program ? `/programs/${program.id}` : '/programs',
            outreachBody(program ? 'PUT' : 'POST', {
              ...Object.fromEntries(form),
              peopleReached: form.get('peopleReached') ? Number(form.get('peopleReached')) : null,
              leadUserId: form.get('leadUserId') || null,
              firstProgram: form.get('firstProgram') || null,
              teamNumber: form.get('teamNumber') || null,
              allowSwaps: form.has('allowSwaps'),
            }),
          );
          await saved(program?.id ?? result.id);
        });
      }}
    >
      <h2 className="text-lg font-semibold">{program ? 'Edit program' : 'New program'}</h2>
      <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
        <label htmlFor="program-name" className={fieldStyle}>
          Program name
          <Input id="program-name" name="name" defaultValue={program?.name} required />
        </label>
        <label className={fieldStyle}>
          Program type
          <select
            className={selectStyle}
            name="type"
            value={type}
            onChange={(event) => setType(event.target.value)}
          >
            <option value="school">School program</option>
            <option value="mentorship">Team mentorship</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label htmlFor="program-partnerName" className={fieldStyle}>
          Partner
          <Input
            id="program-partnerName"
            name="partnerName"
            defaultValue={program?.partnerName}
            placeholder="School or organization"
            required
          />
        </label>
        <label htmlFor="program-reach" className={fieldStyle}>
          People reached
          <Input
            id="program-reach"
            type="number"
            name="peopleReached"
            min={0}
            max={2147483647}
            defaultValue={program?.peopleReached ?? ''}
            aria-describedby="program-reach-help"
          />
          <span id="program-reach-help" className="font-normal text-muted-foreground">
            Count each person once across the entire program. Leave blank if unknown.
          </span>
        </label>
        <label htmlFor="program-location" className={fieldStyle}>
          Location
          <Input id="program-location" name="location" defaultValue={program?.location} required />
        </label>
        {type === 'mentorship' && (
          <>
            <label className={fieldStyle}>
              FIRST program
              <select
                name="firstProgram"
                className={selectStyle}
                defaultValue={program?.firstProgram ?? ''}
              >
                <option value="">Unspecified</option>
                <option>FLL</option>
                <option>FTC</option>
              </select>
            </label>
            <label htmlFor="program-teamNumber" className={fieldStyle}>
              Team number
              <Input
                id="program-teamNumber"
                name="teamNumber"
                defaultValue={program?.teamNumber ?? ''}
              />
            </label>
          </>
        )}
        <PersonSelect
          name="leadUserId"
          label="Program lead"
          initial={program?.leadUserId}
          people={supervisors}
        />
        {program && (
          <label className={fieldStyle}>
            Status
            <select className={selectStyle} name="status" defaultValue={program.status}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="archived">Archived</option>
            </select>
          </label>
        )}
        <div className="space-y-1.5 text-sm sm:col-span-2">
          <label className="flex items-center gap-2 font-medium">
            <input
              className="size-4 accent-primary"
              type="checkbox"
              name="allowSwaps"
              defaultChecked={program?.allowSwaps ?? true}
              aria-describedby="program-swaps-help"
            />
            Allow volunteer swaps
          </label>
          <p id="program-swaps-help" className="text-muted-foreground">
            Turning this off expires pending swap requests. Volunteers keep their spots, and open
            spots are still available for signup.
          </p>
        </div>
        <label className={`${fieldStyle} sm:col-span-2`}>
          Description
          <textarea
            name="description"
            defaultValue={program?.description ?? ''}
            className="min-h-16 rounded-lg border bg-transparent p-2"
          />
        </label>
      </fieldset>
      {alert}
      <div className="flex gap-2">
        <Button disabled={pending} type="submit">
          Save program
        </Button>
        <Button disabled={pending} type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function Roster({
  program,
  data,
  refresh,
  today,
}: {
  program: Program;
  data: ProgramsView;
  refresh: () => Promise<void>;
  today: string;
}) {
  const { pending, run, alert } = useProgramAction();
  const [ending, setEnding] = useState<Membership | null>(null);
  const members = data.memberships.filter((member) => member.programId === program.id);
  const path = `/programs/${program.id}/roster`;
  return (
    <div className="space-y-4">
      {program.status === 'active' && data.season && (
        <form
          className={panelStyle}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const payload = Object.fromEntries(new FormData(form));
            void run(async () => {
              await outreachRequest(path, outreachBody('POST', payload));
              form.reset();
              await refresh();
            });
          }}
        >
          <p className="text-sm text-muted-foreground">
            Regular volunteers join upcoming sessions in their date range, except dates they have
            already swapped. Substitutes can fill individual sessions. Ending membership stops
            automatic enrollment in newly published sessions. Existing signups remain.
          </p>
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" disabled={pending}>
            <PersonSelect people={data.students} name="userId" label="Student" required />
            <label className={fieldStyle}>
              Role
              <select className={selectStyle} name="role">
                <option value="regular">Regular volunteer</option>
                <option value="substitute">Substitute</option>
              </select>
            </label>
            <label htmlFor="program-startsOn" className={fieldStyle}>
              Starts on
              <Input
                id="program-startsOn"
                type="date"
                name="startsOn"
                defaultValue={today}
                min={data.season.startsOn}
                max={data.season.endsOn}
                required
              />
            </label>
            <label htmlFor="program-endsOn" className={fieldStyle}>
              Ends on
              <Input
                id="program-endsOn"
                type="date"
                name="endsOn"
                defaultValue={data.season.endsOn}
                min={today}
                max={data.season.endsOn}
                required
              />
            </label>
          </fieldset>
          <Button type="submit" disabled={pending}>
            Add to roster
          </Button>
        </form>
      )}
      {alert}
      {members.length === 0 ? (
        <p className="text-sm text-muted-foreground">No volunteers on this roster yet.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {members.map((member) => (
            <li
              key={member.id}
              className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
            >
              <div>
                <p className="font-semibold">{member.name}</p>
                <p className="text-muted-foreground">
                  {member.role === 'regular' ? 'Regular volunteer' : 'Substitute'} ·{' '}
                  {member.startsOn} – {member.endsOn}
                </p>
              </div>
              {member.endedAt || member.endsOn < today ? (
                <span>Ended</span>
              ) : (
                <Button variant="outline" disabled={pending} onClick={() => setEnding(member)}>
                  End membership
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {ending && (
        <ConfirmDialog
          title={`End membership for ${ending.name}?`}
          description="Existing signups remain. New sessions published later will not enroll them automatically."
          confirmLabel="End membership"
          onClose={() => setEnding(null)}
          onConfirm={() => {
            void run(async () => {
              await outreachRequest(`${path}/${ending.id}/end`, outreachBody('POST'));
              await refresh();
            });
          }}
        />
      )}
    </div>
  );
}

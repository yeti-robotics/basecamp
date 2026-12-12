import { useForm, useStore } from '@tanstack/react-form';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/input';
import { type OutreachPerson, outreachBody, outreachRequest } from '@/lib/outreach';
import type { Membership, Program, ProgramsView } from '@/lib/programs';
import { stringField, submitForm } from '@/lib/submit-form';
import { useOutreachAction } from './queries';

export const selectStyle =
  'h-9 min-w-0 w-full rounded-lg border border-input bg-background px-2 text-sm';
export const fieldStyle = 'grid min-w-0 gap-1.5 text-sm font-medium';
export const panelStyle = 'space-y-4 rounded-xl border bg-card p-4 sm:p-5';

export function useProgramAction() {
  const { run, pending, error } = useOutreachAction();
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
  label,
  required = false,
  ...input
}: {
  people: OutreachPerson[];
  label: string;
  required?: boolean;
} & ReturnType<typeof stringField>) {
  return (
    <label className={fieldStyle}>
      {label}
      <select aria-label={label} className={selectStyle} {...input} required={required}>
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
  const form = useForm({
    defaultValues: {
      name: program?.name ?? '',
      type: String(program?.type ?? 'school'),
      partnerName: program?.partnerName ?? '',
      peopleReached: String(program?.peopleReached ?? ''),
      location: program?.location ?? '',
      firstProgram: String(program?.firstProgram ?? ''),
      teamNumber: program?.teamNumber ?? '',
      leadUserId: supervisors.find((person) => person.id === program?.leadUserId)?.id ?? '',
      status: String(program?.status ?? 'active'),
      allowSwaps: program?.allowSwaps ?? true,
      description: program?.description ?? '',
    },
    onSubmit: ({ value }) => {
      const mentorship = value.type === 'mentorship';
      void run(async () => {
        const result = await outreachRequest<{ id: number }>(
          program ? `/programs/${program.id}` : '/programs',
          outreachBody(program ? 'PUT' : 'POST', {
            ...value,
            status: program ? value.status : undefined,
            peopleReached: value.peopleReached ? Number(value.peopleReached) : null,
            leadUserId: value.leadUserId || null,
            firstProgram: (mentorship && value.firstProgram) || null,
            teamNumber: (mentorship && value.teamNumber) || null,
          }),
        );
        await saved(program?.id ?? result.id);
      });
    },
  });
  const type = useStore(form.store, (state) => state.values.type);
  return (
    <form className={panelStyle} onSubmit={submitForm(form)}>
      <h2 className="text-lg font-semibold">{program ? 'Edit program' : 'New program'}</h2>
      <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
        <label htmlFor="program-name" className={fieldStyle}>
          Program name
          <form.Field name="name">
            {(input) => <Input id="program-name" {...stringField(input)} required />}
          </form.Field>
        </label>
        <form.Field
          name="type"
          listeners={{
            onChange: ({ value }) => {
              if (value !== 'mentorship') {
                form.resetField('firstProgram');
                form.resetField('teamNumber');
              }
            },
          }}
        >
          {(input) => (
            <label className={fieldStyle}>
              Program type
              <select className={selectStyle} {...stringField(input)}>
                <option value="school">School program</option>
                <option value="mentorship">Team mentorship</option>
                <option value="other">Other</option>
              </select>
            </label>
          )}
        </form.Field>
        <label htmlFor="program-partnerName" className={fieldStyle}>
          Partner
          <form.Field name="partnerName">
            {(input) => (
              <Input
                id="program-partnerName"
                {...stringField(input)}
                placeholder="School or organization"
                required
              />
            )}
          </form.Field>
        </label>
        <label htmlFor="program-reach" className={fieldStyle}>
          People reached
          <form.Field name="peopleReached">
            {(input) => (
              <Input
                id="program-reach"
                type="number"
                {...stringField(input)}
                min={0}
                max={2147483647}
                aria-describedby="program-reach-help"
              />
            )}
          </form.Field>
          <span id="program-reach-help" className="font-normal text-muted-foreground">
            Count each person once across the entire program. Leave blank if unknown.
          </span>
        </label>
        <label htmlFor="program-location" className={fieldStyle}>
          Location
          <form.Field name="location">
            {(input) => <Input id="program-location" {...stringField(input)} required />}
          </form.Field>
        </label>
        {type === 'mentorship' && (
          <>
            <form.Field name="firstProgram">
              {(input) => (
                <label className={fieldStyle}>
                  FIRST program
                  <select {...stringField(input)} className={selectStyle}>
                    <option value="">Unspecified</option>
                    <option>FLL</option>
                    <option>FTC</option>
                  </select>
                </label>
              )}
            </form.Field>
            <label htmlFor="program-teamNumber" className={fieldStyle}>
              Team number
              <form.Field name="teamNumber">
                {(input) => <Input id="program-teamNumber" {...stringField(input)} />}
              </form.Field>
            </label>
          </>
        )}
        <form.Field name="leadUserId">
          {(input) => (
            <PersonSelect {...stringField(input)} label="Program lead" people={supervisors} />
          )}
        </form.Field>
        {program && (
          <form.Field name="status">
            {(input) => (
              <label className={fieldStyle}>
                Status
                <select className={selectStyle} {...stringField(input)}>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="archived">Archived</option>
                </select>
              </label>
            )}
          </form.Field>
        )}
        <div className="space-y-1.5 text-sm sm:col-span-2">
          <form.Field name="allowSwaps">
            {(input) => (
              <label className="flex items-center gap-2 font-medium">
                <input
                  className="size-4 accent-primary"
                  type="checkbox"
                  name={input.name}
                  checked={input.state.value}
                  onBlur={input.handleBlur}
                  onChange={(event) => input.handleChange(event.target.checked)}
                  aria-describedby="program-swaps-help"
                />
                Allow volunteer swaps
              </label>
            )}
          </form.Field>
          <p id="program-swaps-help" className="text-muted-foreground">
            Turning this off expires pending swap requests. Volunteers keep their spots, and open
            spots are still available for signup.
          </p>
        </div>
        <form.Field name="description">
          {(input) => (
            <label className={`${fieldStyle} sm:col-span-2`}>
              Description
              <textarea
                {...stringField(input)}
                className="min-h-16 rounded-lg border bg-transparent p-2"
              />
            </label>
          )}
        </form.Field>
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
  const form = useForm({
    defaultValues: {
      userId: '',
      role: 'regular',
      startsOn: today,
      endsOn: data.season?.endsOn ?? '',
    },
    onSubmit: ({ value, formApi }) => {
      void run(async () => {
        await outreachRequest(path, outreachBody('POST', value));
        formApi.reset();
        await refresh();
      });
    },
  });
  return (
    <div className="space-y-4">
      {program.status === 'active' && data.season && (
        <form className={panelStyle} onSubmit={submitForm(form)}>
          <p className="text-sm text-muted-foreground">
            Regular volunteers join upcoming sessions in their date range, except dates they have
            already swapped. Substitutes can fill individual sessions. Ending membership stops
            automatic enrollment in newly published sessions. Existing signups remain.
          </p>
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" disabled={pending}>
            <form.Field name="userId">
              {(input) => (
                <PersonSelect
                  people={data.students}
                  {...stringField(input)}
                  label="Student"
                  required
                />
              )}
            </form.Field>
            <form.Field name="role">
              {(input) => (
                <label className={fieldStyle}>
                  Role
                  <select className={selectStyle} {...stringField(input)}>
                    <option value="regular">Regular volunteer</option>
                    <option value="substitute">Substitute</option>
                  </select>
                </label>
              )}
            </form.Field>
            <label htmlFor="program-startsOn" className={fieldStyle}>
              Starts on
              <form.Field name="startsOn">
                {(input) => (
                  <Input
                    id="program-startsOn"
                    type="date"
                    {...stringField(input)}
                    min={data.season?.startsOn}
                    max={data.season?.endsOn}
                    required
                  />
                )}
              </form.Field>
            </label>
            <label htmlFor="program-endsOn" className={fieldStyle}>
              Ends on
              <form.Field name="endsOn">
                {(input) => (
                  <Input
                    id="program-endsOn"
                    type="date"
                    {...stringField(input)}
                    min={today}
                    max={data.season?.endsOn}
                    required
                  />
                )}
              </form.Field>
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

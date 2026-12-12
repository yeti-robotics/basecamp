import { Plus, X } from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/input';
import {
  formatOutreachDate,
  type OutreachOpportunity,
  type OutreachView,
  outreachBody,
  outreachRequest,
} from '@/lib/outreach';
import type { Program, ProgramsView } from '@/lib/programs';
import {
  fieldStyle,
  PersonSelect,
  panelStyle,
  selectStyle,
  useProgramAction,
} from './ProgramForms';
import { useInvalidateOpportunity } from './queries';
import { SwapRequests } from './SwapRequests';

const eastern = { timeZone: 'America/New_York' };
const displayTime = new Intl.DateTimeFormat('en-US', { ...eastern, timeStyle: 'short' });
const clock = new Intl.DateTimeFormat('en-GB', {
  ...eastern,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const date = new Intl.DateTimeFormat('en-CA', eastern);
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type ScheduleProps = {
  program: Program;
  sessions: OutreachOpportunity[];
  now: string;
  view: OutreachView;
  season: ProgramsView['season'];
  refresh: () => Promise<void>;
};

function ScheduleDates({
  session,
  today,
  season,
  scope,
  repeat,
  setRepeat,
  setScope,
}: {
  session?: OutreachOpportunity;
  today: string;
  season: ScheduleProps['season'];
  scope: string;
  repeat: string;
  setRepeat: (repeat: string) => void;
  setScope: (scope: string) => void;
}) {
  const once = repeat === 'once';
  return (
    <>
      {session ? (
        <label className={fieldStyle}>
          Apply to
          <select className={selectStyle} value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="one">This session only</option>
            {session.scheduleId && (
              <>
                <option value="following">This and following sessions</option>
                <option value="all">All upcoming sessions in this series</option>
              </>
            )}
          </select>
        </label>
      ) : (
        <label className={fieldStyle}>
          Repeats
          <select
            className={selectStyle}
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
          >
            <option value="weekly">Weekly</option>
            <option value="biweekly">Every other week</option>
            <option value="once">Once</option>
          </select>
        </label>
      )}
      {scope === 'one' && (
        <label htmlFor="program-startsOn" className={fieldStyle}>
          Starts on
          <Input
            id="program-startsOn"
            type="date"
            name="startsOn"
            defaultValue={session ? date.format(new Date(session.startsAt)) : undefined}
            min={today}
            max={season?.endsOn}
            required
          />
        </label>
      )}
      {!session && !once && (
        <>
          <label htmlFor="program-endsOn" className={fieldStyle}>
            Ends on
            <Input
              id="program-endsOn"
              type="date"
              name="endsOn"
              min={today}
              max={season?.endsOn}
              required
            />
          </label>
          <fieldset className="col-span-full flex flex-wrap gap-3">
            <legend className="mb-2 text-sm font-medium">Days of the week</legend>
            {weekdays.map((day, index) => (
              <label key={day} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  name="days"
                  value={index}
                  className="size-4 accent-primary"
                />
                {day}
              </label>
            ))}
          </fieldset>
        </>
      )}
    </>
  );
}

function SessionFields({
  session,
  program,
  view,
}: Pick<ScheduleProps, 'program' | 'view'> & { session?: OutreachOpportunity }) {
  return (
    <>
      <label htmlFor="program-startsAt" className={fieldStyle}>
        Start time
        <Input
          id="program-startsAt"
          name="startsAt"
          type="time"
          defaultValue={session ? clock.format(new Date(session.startsAt)) : '15:00'}
          required
        />
      </label>
      <label htmlFor="program-endsAt" className={fieldStyle}>
        End time
        <Input
          id="program-endsAt"
          name="endsAt"
          type="time"
          defaultValue={session ? clock.format(new Date(session.endsAt)) : '17:00'}
          required
        />
      </label>
      <label htmlFor="program-location" className={fieldStyle}>
        Location
        <Input
          id="program-location"
          name="location"
          defaultValue={session?.location ?? program.location}
          required
        />
      </label>
      <label htmlFor="program-capacity" className={fieldStyle}>
        Capacity
        <Input
          id="program-capacity"
          name="capacity"
          type="number"
          min={1}
          max={10000}
          defaultValue={session?.capacity ?? 4}
          required
        />
      </label>
      <label htmlFor="program-leadMinutes" className={fieldStyle}>
        Close signup (minutes before start)
        <Input
          id="program-leadMinutes"
          name="leadMinutes"
          type="number"
          min={0}
          max={525600}
          defaultValue={
            session
              ? Math.round(
                  (Date.parse(session.startsAt) - Date.parse(session.registrationClosesAt)) / 60000,
                )
              : 0
          }
          required
        />
      </label>
      <PersonSelect
        name="supervisorUserId"
        label="Supervising mentor"
        people={view.supervisors}
        initial={session ? session.supervisorUserId : program.leadUserId}
      />
    </>
  );
}

function ScheduleForm({
  program,
  view,
  season,
  now,
  sessions,
  session,
  close,
  refresh,
}: ScheduleProps & { session?: OutreachOpportunity; close: () => void }) {
  const { pending, run, alert } = useProgramAction();
  const [repeat, setRepeat] = useState('weekly');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [scope, setScope] = useState('one');
  const [breaks, setBreaks] = useState<number[]>([]);
  const nextBreak = useRef(0);
  const [preview, setPreview] = useState<string[] | null>(null);
  const once = repeat === 'once';
  const path = `/programs/${program.id}`;
  const today = date.format(new Date(now));
  const allInScope = session
    ? sessions.filter(
        (item) =>
          item.id === session.id ||
          (scope !== 'one' &&
            session.scheduleId &&
            item.scheduleId === session.scheduleId &&
            item.status === 'scheduled' &&
            Date.parse(item.startsAt) > Date.parse(now) &&
            (scope === 'all' || Date.parse(item.startsAt) >= Date.parse(session.startsAt))),
      )
    : [];
  const affected = allInScope.filter((item) => !item.isScheduleOverride || item.id === session?.id);
  function summary(items: OutreachOpportunity[]) {
    const count = items.reduce((sum, item) => sum + item.registeredCount, 0);
    return `${items.length} ${items.length === 1 ? 'session' : 'sessions'} · ${count} ${count === 1 ? 'registration' : 'registrations'}`;
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const settings = {
      location: form.get('location'),
      capacity: Number(form.get('capacity')),
      startsAt: form.get('startsAt'),
      endsAt: form.get('endsAt'),
      supervisorUserId: form.get('supervisorUserId') || null,
      leadMinutes: Number(form.get('leadMinutes')),
    };
    void run(async () => {
      if (session) {
        await outreachRequest(
          `${path}/sessions/${session.id}`,
          outreachBody('POST', {
            ...settings,
            scope,
            cancel: false,
            date: scope === 'one' ? form.get('startsOn') : undefined,
          }),
        );
      } else {
        const startsOn = String(form.get('startsOn'));
        const result = await outreachRequest<{ dates: string[] }>(
          `${path}/schedules${preview ? '' : '/preview'}`,
          outreachBody('POST', {
            ...settings,
            startsOn,
            endsOn: once ? startsOn : form.get('endsOn'),
            days: once ? [new Date(startsOn).getUTCDay()] : form.getAll('days').map(Number),
            intervalWeeks: repeat === 'biweekly' ? 2 : 1,
            breaks: once
              ? []
              : breaks.map((key) => ({
                  name: form.get(`name${key}`),
                  startsOn: form.get(`start${key}`),
                  endsOn: form.get(`end${key}`),
                })),
          }),
        );
        if (!preview) {
          setPreview(result.dates);
          return;
        }
      }
      await refresh();
      close();
    });
  }

  return (
    <form onSubmit={submit} onChange={() => setPreview(null)} className={panelStyle}>
      <h3 className="font-semibold">{session ? 'Manage session' : 'Add schedule'}</h3>
      <p className="text-sm text-muted-foreground">All dates and times are Eastern.</p>
      <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" disabled={pending}>
        <ScheduleDates
          session={session}
          today={today}
          season={season}
          scope={scope}
          repeat={repeat}
          setRepeat={setRepeat}
          setScope={setScope}
        />
        <SessionFields session={session} program={program} view={view} />
        {!session && !once && (
          <>
            {breaks.map((key) => (
              <div
                key={key}
                className="col-span-full grid items-end gap-2 rounded-lg bg-muted/50 p-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
              >
                <label htmlFor={`program-name${key}`} className={fieldStyle}>
                  Break name
                  <Input id={`program-name${key}`} name={`name${key}`} required />
                </label>
                <label htmlFor={`program-start${key}`} className={fieldStyle}>
                  Break starts
                  <Input id={`program-start${key}`} type="date" name={`start${key}`} required />
                </label>
                <label htmlFor={`program-end${key}`} className={fieldStyle}>
                  Break ends
                  <Input id={`program-end${key}`} type="date" name={`end${key}`} required />
                </label>
                <Button
                  type="button"
                  aria-label="Remove break"
                  variant="outline"
                  size="icon"
                  onClick={() => {
                    setPreview(null);
                    setBreaks(breaks.filter((id) => id !== key));
                  }}
                >
                  <X />
                </Button>
              </div>
            ))}
            <Button
              className="w-fit"
              type="button"
              variant="outline"
              disabled={breaks.length >= 24}
              onClick={() => {
                setPreview(null);
                setBreaks([...breaks, nextBreak.current++]);
              }}
            >
              <Plus />
              Add break
            </Button>
          </>
        )}
      </fieldset>
      {preview && (
        <div className="space-y-2" role="status">
          <h4 className="text-sm font-medium">
            {preview.length} {preview.length === 1 ? 'session' : 'sessions'}
          </h4>
          <ul className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
            {preview.map((day) => (
              <li key={day}>
                <Badge variant="secondary">{day}</Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
      {session && (
        <p className="text-sm">
          {summary(affected)}
          {scope !== 'one' &&
            ' · Existing date overrides are preserved when editing other sessions.'}
        </p>
      )}
      {alert}
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending} type="submit">
          {session ? 'Save changes' : preview ? 'Publish schedule' : 'Preview dates'}
        </Button>
        <Button disabled={pending} type="button" variant="outline" onClick={close}>
          Close
        </Button>
        {session && (
          <Button
            variant="destructive"
            disabled={pending}
            type="button"
            onClick={() => setConfirmCancel(true)}
          >
            Cancel sessions
          </Button>
        )}
      </div>
      {session && confirmCancel && (
        <ConfirmDialog
          title={`Cancel ${summary(allInScope)}?`}
          description={program.name}
          confirmLabel="Cancel sessions"
          onClose={() => setConfirmCancel(false)}
          onConfirm={() => {
            void run(async () => {
              await outreachRequest(
                `${path}/sessions/${session.id}`,
                outreachBody('POST', { scope, cancel: true }),
              );
              await refresh();
              close();
            });
          }}
        />
      )}
    </form>
  );
}

async function registerDate(session: OutreachOpportunity) {
  const date = formatOutreachDate(session.startsAt);
  try {
    await outreachRequest(`/${session.id}/register`, outreachBody('POST'));
    return `${date} · Registered`;
  } catch (error) {
    return `${date} · ${error instanceof Error ? error.message : 'Unable to register'}`;
  }
}

// Limit requests for long schedules and return results in calendar order.
async function registerDates(sessions: OutreachOpportunity[], offset = 0): Promise<string[]> {
  const batchSize = 4;
  const results = await Promise.all(sessions.slice(offset, offset + batchSize).map(registerDate));
  if (offset + batchSize >= sessions.length) return results;
  return results.concat(await registerDates(sessions, offset + batchSize));
}

export function ProgramSchedule(props: ScheduleProps) {
  const { view, sessions, program, now, refresh } = props;
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const selectedIds = new Set(selected);
  const [results, setResults] = useState<string[]>([]);
  const { run, pending, alert } = useProgramAction();
  const currentTime = Date.parse(now);
  const upcoming = sessions.filter(
    (item) => item.status === 'scheduled' && Date.parse(item.startsAt) > currentTime,
  );
  const past = sessions
    .filter((item) => item.status !== 'scheduled' || Date.parse(item.startsAt) <= currentTime)
    .reverse();
  const open = program.status === 'active';
  const invalidate = useInvalidateOpportunity();
  function signup() {
    void run(async () => {
      const reports = await registerDates(upcoming.filter((item) => selectedIds.has(item.id)));
      for (const id of selectedIds) void invalidate(id);
      setResults(reports);
      setSelected([]);
      await refresh();
    });
  }
  function row(session: OutreachOpportunity) {
    const future = session.status === 'scheduled' && Date.parse(session.startsAt) > currentTime;
    const registered = session.registeredAt !== null && !session.withdrawnAt;
    const canRegister = view.canRegister && future && session.seasonId === view.seasonId;
    const canSwap = canRegister && program.allowSwaps;
    const available =
      future &&
      session.capacity > session.registeredCount &&
      Date.parse(session.registrationClosesAt) > currentTime;
    const start = formatOutreachDate(session.startsAt);
    return (
      <li key={session.id} className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex min-w-0 items-center gap-3">
            {canRegister && !registered && available && (
              <input
                className="size-5 shrink-0 accent-primary"
                type="checkbox"
                aria-label={start}
                disabled={pending}
                checked={selectedIds.has(session.id)}
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? [...selected, session.id]
                      : selected.filter((id) => id !== session.id),
                  )
                }
              />
            )}
            <div className="min-w-0">
              <p className="font-medium">
                {start} – {displayTime.format(new Date(session.endsAt))} ET
              </p>
              <p className="break-words text-muted-foreground">
                {session.location} · {session.supervisor ?? 'Unassigned mentor'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {session.status === 'cancelled' ? (
              <Badge variant="destructive">Cancelled</Badge>
            ) : (
              <>
                <span>
                  {session.registeredCount} of {session.capacity} volunteers
                </span>
                {registered ? (
                  <Badge className="capitalize">{session.attendanceOutcome ?? 'Registered'}</Badge>
                ) : (
                  future &&
                  !available && (
                    <Badge variant="outline">
                      {session.capacity <= session.registeredCount ? 'Full' : 'Closed'}
                    </Badge>
                  )
                )}
              </>
            )}
            {view.canManage && future && session.seasonId === view.seasonId && (
              <Button
                variant="outline"
                disabled={editing !== null}
                onClick={() => setEditing(session.id)}
              >
                Manage session
              </Button>
            )}
          </div>
        </div>
        <SwapRequests
          eventId={session.id}
          canRequest={canSwap && registered}
          canRespond={canSwap}
          ready={!pending}
          swaps={view.swaps.filter((swap) => swap.eventId === session.id)}
          onChanged={() => {
            setSelected((ids) => ids.filter((id) => id !== session.id));
            void refresh();
          }}
        />
        {editing === session.id && (
          <ScheduleForm {...props} session={session} close={() => setEditing(null)} />
        )}
      </li>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Upcoming sessions</h3>
        {view.canManage && open && editing === null && (
          <Button onClick={() => setEditing('new')}>
            <Plus />
            Add schedule
          </Button>
        )}
        {view.canRegister && upcoming.length > 0 && (
          <Button disabled={!selected.length || pending} onClick={signup}>
            Sign up for selected dates ({selected.length})
          </Button>
        )}
      </div>
      {!program.allowSwaps && (
        <p className="text-sm text-muted-foreground">
          Volunteer swaps are disabled for this program.
        </p>
      )}
      {view.canRegister && program.allowSwaps && upcoming.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Choose the dates you can commit to. If your plans change, request a swap. You keep your
          spot until a replacement accepts.
        </p>
      )}
      {alert}
      {results.length > 0 && (
        <ul aria-live="polite" className="rounded-lg border bg-muted/30 p-3 text-sm">
          {results.map((result) => (
            <li key={result}>{result}</li>
          ))}
        </ul>
      )}
      {editing === 'new' && <ScheduleForm {...props} close={() => setEditing(null)} />}
      {upcoming.length > 0 ? (
        <ul className="divide-y rounded-xl border bg-card">{upcoming.map(row)}</ul>
      ) : (
        <p className="text-sm text-muted-foreground">No upcoming sessions.</p>
      )}
      {past.length > 0 && (
        <>
          <h3 className="font-semibold">Started and cancelled sessions</h3>
          <ul className="divide-y rounded-xl border bg-card">{past.map(row)}</ul>
        </>
      )}
    </div>
  );
}

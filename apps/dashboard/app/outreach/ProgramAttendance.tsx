import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatOutreachDate, type OutreachOpportunity } from '@/lib/outreach';
import { missingAttendance, type ProgramsView } from '@/lib/programs';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';
import { EventEngagements } from './EventEngagements';
import { ProgramReport } from './ProgramReport';
import { RollCall } from './RollCall';

type Props = {
  programId: number;
  sessions: OutreachOpportunity[];
  data: ProgramsView;
  now: string;
  refresh: () => Promise<void>;
};

export function ProgramAttendance({ programId, sessions, data, now, refresh }: Props) {
  const { teamZone, zoneLabel } = useTeamTimeZone();
  const selector = useRef<HTMLSelectElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const active = sessions
    .filter((s) => s.status === 'scheduled')
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const started = active.filter((s) => Date.parse(s.startsAt) <= Date.parse(now)).reverse();
  const upcoming = active.filter((s) => Date.parse(s.startsAt) > Date.parse(now));
  const needsAttendance = missingAttendance(active, data.marks, now);
  const pendingIds = new Set(needsAttendance.map((s) => s.id));
  const current = started.find((s) => s.id === selected) ?? needsAttendance[0] ?? started[0];
  const openSpots = upcoming.reduce(
    (sum, s) => sum + Math.max(0, s.capacity - s.registeredCount),
    0,
  );

  function review(id: number) {
    setSelected(id);
    selector.current?.focus();
    selector.current?.scrollIntoView?.({ block: 'center' });
  }

  return (
    <div className="min-w-0 space-y-6 text-sm">
      {needsAttendance.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2">
          <p className="font-medium">
            Attendance needed for {needsAttendance.length}{' '}
            {needsAttendance.length === 1 ? 'session' : 'sessions'}
          </p>
          <Button variant="outline" onClick={() => review(needsAttendance.at(-1)!.id)}>
            Review oldest
          </Button>
        </div>
      )}
      {current ? (
        <>
          <label className="grid gap-1.5 font-medium">
            Session to review
            <select
              className="h-10 w-full min-w-0 rounded-lg border bg-background px-2"
              ref={selector}
              value={current.id}
              onChange={(e) => setSelected(Number(e.target.value))}
            >
              {started.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatOutreachDate(s.startsAt, teamZone)} {zoneLabel} · {s.name}
                  {pendingIds.has(s.id) ? ' · Attendance needed' : ''}
                </option>
              ))}
            </select>
          </label>
          <RollCall
            key={current.id}
            session={current}
            ended={Date.parse(current.endsAt) <= Date.parse(now)}
            onSaved={async () => {
              setSelected(current.id);
              await refresh();
            }}
          />
          {Date.parse(current.endsAt) <= Date.parse(now) && (
            <EventEngagements
              key={`${current.id}-${current.engagements ?? 'unknown'}`}
              event={current}
              onChanged={async () => {
                setSelected(current.id);
                await refresh();
              }}
            />
          )}
          <ProgramReport
            sessions={started}
            marks={data.marks}
            programId={programId}
            peopleReached={data.programs.find((p) => p.id === programId)?.peopleReached ?? null}
            select={review}
          />
        </>
      ) : (
        <p className="text-muted-foreground">
          Attendance opens when a session starts. Refresh the page at the start time.
        </p>
      )}
      {upcoming.length > 0 && (
        <details className="rounded-lg border p-4">
          <summary className="cursor-pointer font-medium">
            Upcoming staffing · <span>{openSpots} open spots</span> across {upcoming.length}{' '}
            {upcoming.length === 1 ? 'session' : 'sessions'}
          </summary>
          <ul className="mt-3 divide-y">
            {upcoming.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {formatOutreachDate(s.startsAt, teamZone)} {zoneLabel}
                </span>
                <span className="tabular-nums">
                  {s.registeredCount} of {s.capacity} registered ·{' '}
                  {s.supervisor ?? 'No supervisor assigned'}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

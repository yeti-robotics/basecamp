import { Button } from '@/components/ui/button';
import { downloadCsv, toCsv } from '@/lib/csv';
import { formatOutreachDate, type OutreachOpportunity } from '@/lib/outreach';
import { activeVolunteers, approvedHours, type Mark } from '@/lib/programs';
import { dateFormatterByZone } from '@/lib/team-time-zone';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';

type Session = Pick<
  OutreachOpportunity,
  | 'id'
  | 'name'
  | 'startsAt'
  | 'endsAt'
  | 'registeredCount'
  | 'capacity'
  | 'status'
  | 'heldAt'
  | 'impactNotes'
  | 'engagements'
>;
type Props = {
  peopleReached: number | null;
  sessions: Session[];
  marks: Mark[];
  select: (id: number) => void;
  programId: number;
};

function rate(marks: Mark[]) {
  const present = marks.filter((row) => row.outcome === 'present').length;
  const expected = present + marks.filter((row) => row.outcome === 'absent').length;
  return expected ? `${Math.round((present / expected) * 100)}%` : '—';
}

function label(outcome: Mark['outcome']) {
  return outcome ? outcome.charAt(0).toUpperCase() + outcome.slice(1) : 'Unmarked';
}

const month = dateFormatterByZone('en-US', {
  month: 'short',
  year: 'numeric',
});

const tone = {
  present: 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200',
  absent: 'bg-destructive/10 text-destructive',
  excused: 'bg-muted',
  unmarked: 'text-muted-foreground',
};

export function ProgramReport({ sessions, marks, select, programId, peopleReached }: Props) {
  const { teamZone, zoneLabel } = useTeamTimeZone();
  const volunteers = new Map<string, { name: string; dates: Map<number, Mark> }>();
  const bySession = new Map<number, Mark[]>(sessions.map((session) => [session.id, []]));
  for (const mark of marks) {
    const column = bySession.get(mark.eventId);
    if (!column) continue;
    column.push(mark);
    const volunteer = volunteers.get(mark.userId) ?? {
      name: mark.name,
      dates: new Map<number, Mark>(),
    };
    volunteer.dates.set(mark.eventId, mark);
    volunteers.set(mark.userId, volunteer);
  }
  const rows = [...volunteers.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name));
  const entries = [...bySession.values()].flat();
  const held = sessions.filter((s) => s.heldAt);
  const engagements = sessions.flatMap((session) =>
    session.engagements == null ? [] : [session.engagements],
  );

  const totalEngagements = engagements.reduce((total, value) => total + value, 0);

  const monthly = new Map<string, Mark[]>();
  for (const session of sessions) {
    const key = month(teamZone).format(new Date(session.startsAt));
    const group = monthly.get(key) ?? [];
    group.push(...(bySession.get(session.id) ?? []));
    monthly.set(key, group);
  }

  function exportReport() {
    downloadCsv(
      `program-${programId}-impact.csv`,
      toCsv([
        [
          'Session',
          'Start (UTC)',
          'Held',
          'Present',
          'Absent',
          'Excused',
          'Unmarked',
          'Volunteer hours',
          'Notes',
          'Engagements',
          'Unique people reached (program)',
        ],
        ...sessions.map((s) => {
          const roster = bySession.get(s.id) ?? [];
          return [
            s.name,
            s.startsAt,
            Boolean(s.heldAt),
            ...['present', 'absent', 'excused', null].map(
              (status) => roster.filter((m) => m.outcome === status).length,
            ),
            approvedHours(roster),
            s.impactNotes,
            s.engagements,
            s.id === held[0]?.id ? peopleReached : null,
          ];
        }),
      ]),
    );
  }

  return (
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">Program impact</h3>
        <Button variant="outline" onClick={exportReport}>
          Export impact CSV
        </Button>
      </div>
      <ul className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-5">
        {[
          `${held.length} sessions held`,
          `${approvedHours(entries)} volunteer hours`,
          `${activeVolunteers(entries)} unique volunteers`,
          peopleReached === null
            ? 'Unique reach unknown'
            : `${peopleReached} ${peopleReached === 1 ? 'unique person' : 'unique people'} reached`,
          engagements.length
            ? `${totalEngagements} ${totalEngagements === 1 ? 'engagement' : 'engagements'}`
            : 'Engagements unknown',
        ].map((text) => (
          <li className="rounded-lg bg-muted/60 p-3 font-medium tabular-nums" key={text}>
            {text}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        The unique count covers the entire program. Session engagements can count the same person
        again.
      </p>
      <div className="overflow-auto rounded-lg border">
        <table
          aria-label="Monthly participation"
          className="w-full text-right text-sm tabular-nums"
        >
          <thead className="border-b bg-muted/40">
            <tr>
              <th className="p-3 text-left" scope="col">
                Month
              </th>
              <th className="p-3" scope="col">
                Volunteers
              </th>
              <th className="p-3" scope="col">
                Attendance
              </th>
              <th className="p-3" scope="col">
                Approved hours
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {[...monthly].map(([period, group]) => (
              <tr key={period}>
                <th className="whitespace-nowrap p-3 text-left font-medium" scope="row">
                  {period}
                </th>
                <td className="p-3">{activeVolunteers(group)}</td>
                <td className="p-3">{rate(group)}</td>
                <td className="p-3">{approvedHours(group)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="pt-2 text-lg font-semibold">Attendance matrix</h3>
      <p className="text-sm text-muted-foreground">
        Select a date or mark to review the session. Rates use present and absent marks only. A dash
        means no registration or no rate yet.
      </p>
      <div className="overflow-auto rounded-lg border">
        <table aria-label="Attendance matrix" className="w-full text-center text-sm tabular-nums">
          <thead className="border-b bg-muted/40">
            <tr>
              <th scope="col" className="sticky left-0 bg-card px-3 text-left">
                Volunteer
              </th>
              <th scope="col" className="px-2">
                Rate
              </th>
              {sessions.map((s) => (
                <th scope="col" key={s.id}>
                  <Button
                    variant="link"
                    className="h-auto max-w-32 whitespace-normal py-2"
                    onClick={() => select(s.id)}
                  >
                    {formatOutreachDate(s.startsAt, teamZone)} {zoneLabel}
                  </Button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map(([userId, { name, dates }]) => (
              <tr key={userId}>
                <th
                  scope="row"
                  className="sticky left-0 max-w-36 break-words bg-card px-3 py-2 text-left font-medium"
                >
                  {name}
                </th>
                <td>{rate([...dates.values()])}</td>
                {sessions.map((s) => {
                  const mark = dates.get(s.id);
                  return (
                    <td key={s.id} className="p-1">
                      {mark ? (
                        <Button
                          variant="ghost"
                          className={tone[mark.outcome ?? 'unmarked']}
                          onClick={() => select(s.id)}
                        >
                          {label(mark.outcome)}
                        </Button>
                      ) : (
                        '—'
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t bg-muted/40 font-medium">
            <tr>
              <th scope="row" className="sticky left-0 bg-card px-3 py-2 text-left">
                Attendance
              </th>
              <td>{rate(entries)}</td>
              {sessions.map((s) => (
                <td key={s.id}>{rate(bySession.get(s.id) ?? [])}</td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

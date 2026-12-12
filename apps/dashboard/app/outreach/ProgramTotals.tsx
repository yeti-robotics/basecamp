import type { OutreachView } from '@/lib/outreach';
import type { ProgramsView } from '@/lib/programs';

type Props = {
  data: {
    programs: Pick<
      ProgramsView['programs'][number],
      'id' | 'type' | 'partnerName' | 'firstProgram' | 'teamNumber' | 'peopleReached'
    >[];
    marks: Pick<
      ProgramsView['marks'][number],
      'eventId' | 'userId' | 'outcome' | 'creditedHours'
    >[];
  };
  view: {
    seasonId: number | null;
    opportunities: Pick<
      OutreachView['opportunities'][number],
      'id' | 'seasonId' | 'programId' | 'status' | 'heldAt'
    >[];
  };
};

export function ProgramTotals({ data, view }: Props) {
  const sessions = view.opportunities.filter(
    (s) => s.seasonId === view.seasonId && s.programId != null && s.status === 'scheduled',
  );
  const held = sessions.filter((s) => s.heldAt);
  const delivered = new Set(held.map((s) => s.programId));
  const schools = new Set<string>();
  const teams = new Set<string>();
  for (const program of data.programs) {
    if (!delivered.has(program.id)) continue;
    if (program.type === 'school') schools.add(program.partnerName.trim().toLowerCase());
    if (program.type === 'mentorship' && program.firstProgram && program.teamNumber) {
      teams.add(`${program.firstProgram}-${program.teamNumber.trim().toLowerCase()}`);
    }
  }
  const ids = new Set(sessions.map((s) => s.id));
  const marks = data.marks.filter((m) => ids.has(m.eventId));
  const volunteers = new Set(marks.filter((m) => m.outcome === 'present').map((m) => m.userId));
  const hours = marks.reduce((total, m) => total + m.creditedHours, 0);
  const counts = data.programs.flatMap((p) =>
    delivered.has(p.id) && p.peopleReached != null ? [p.peopleReached] : [],
  );
  const metrics = [
    ['Sessions held', held.length],
    ['Schools served', schools.size],
    ['FLL / FTC teams', teams.size],
    ['People reached', counts.length ? counts.reduce((total, n) => total + n, 0) : '—'],
    ['Unique volunteers', volunteers.size],
    ['Approved hours', Number(hours.toFixed(2))],
  ];
  if (!sessions.length) return null;
  return (
    <section aria-label="Season impact" className="space-y-3 rounded-xl border bg-card p-4">
      <h3 className="font-semibold">Program impact this season</h3>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        {counts.length} of {delivered.size} programs with held sessions reported reach. A person who
        joins two programs counts once in each.
      </p>
    </section>
  );
}

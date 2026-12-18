import type { OutreachOpportunity } from '@/lib/outreach';
import { activeVolunteers, approvedHours, type Mark, type Program } from '@/lib/programs';

type Props = {
  data: {
    programs: Pick<
      Program,
      'id' | 'type' | 'partnerName' | 'firstProgram' | 'teamNumber' | 'peopleReached'
    >[];
    marks: Pick<Mark, 'eventId' | 'userId' | 'outcome' | 'creditedHours'>[];
  };
  view: {
    seasonId: number | null;
    opportunities: Pick<
      OutreachOpportunity,
      'id' | 'seasonId' | 'programId' | 'status' | 'heldAt' | 'engagements'
    >[];
  };
};

export function ProgramTotals({ data, view }: Props) {
  const sessions = view.opportunities.filter(
    (s) => s.seasonId === view.seasonId && s.programId != null && s.status === 'scheduled',
  );
  if (!sessions.length) return null;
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
  const counts = data.programs.flatMap((p) =>
    delivered.has(p.id) && p.peopleReached != null ? [p.peopleReached] : [],
  );
  const engagements = sessions.flatMap((session) =>
    session.engagements == null ? [] : [session.engagements],
  );
  const metrics = [
    ['Sessions held', held.length],
    ['Schools served', schools.size],
    ['FLL / FTC teams', teams.size],
    ['Unique people reached', counts.length ? counts.reduce((total, n) => total + n, 0) : '—'],
    ['Engagements', engagements.length ? engagements.reduce((total, n) => total + n, 0) : '—'],
    ['Unique volunteers', activeVolunteers(marks)],
    ['Approved hours', approvedHours(marks)],
  ];
  return (
    <section aria-label="Season impact" className="space-y-3 rounded-xl border bg-card p-4">
      <h3 className="font-semibold">Program impact this season</h3>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-7">
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        {counts.length} of {delivered.size} programs with held sessions reported unique reach.
        Counts may overlap across programs.
      </p>
    </section>
  );
}

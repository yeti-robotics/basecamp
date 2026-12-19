import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import type { AttendanceOverview } from '@/lib/attendance';
import { displayActual, type Eligibility } from '@/lib/eligibility';

function RequirementProgress({
  result,
  noMeetings,
}: {
  result: Eligibility['results'][number];
  noMeetings: boolean;
}) {
  const { metric, threshold, actual, met } = result;
  const attendance = metric === 'attendance';
  const label = attendance ? 'Attendance to date' : 'Outreach';
  const noHoursDue = attendance && noMeetings;
  const displayed = displayActual(result);
  const value = attendance
    ? noHoursDue
      ? `No hours due yet · ${threshold}% target`
      : `${displayed}% attended · ${threshold}% required`
    : `${displayed} of ${threshold} hours`;
  const remaining = Number((threshold - displayed).toFixed(2));
  return (
    <li className="grid content-start gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{value}</span>
      </div>
      {threshold > 0 && !noHoursDue && (
        <Progress
          value={Math.min(100, Math.max(0, (actual / threshold) * 100))}
          aria-label={`${label} progress`}
          aria-valuetext={value}
        />
      )}
      <p className="text-xs text-muted-foreground">
        {met
          ? 'Met'
          : attendance
            ? 'Below target'
            : `${remaining} ${remaining === 1 ? 'hour' : 'hours'} to go`}
      </p>
    </li>
  );
}

export function CompetitionEligibility({ overview }: { overview: AttendanceOverview }) {
  const { eligibility, progress } = overview;
  if (!eligibility) return null;
  const { eligible, override, results } = eligibility;
  const noMeetings = !!progress && progress.completedMeetings === progress.excusedMeetings;
  return (
    <section
      aria-labelledby="competition-heading"
      className="grid gap-4 rounded-xl border bg-card p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="competition-heading" className="mr-auto text-base font-semibold tracking-tight">
          Competition eligibility
        </h2>
        {override !== null && <Badge variant="outline">Admin override</Badge>}
        <Badge variant={eligible ? 'default' : 'secondary'}>
          {eligible ? 'Eligible' : 'Ineligible'}
        </Badge>
      </div>
      {results.length ? (
        <ul className="grid gap-4 sm:grid-flow-col sm:auto-cols-fr sm:gap-8">
          {results.map((result) => (
            <RequirementProgress key={result.metric} result={result} noMeetings={noMeetings} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          No active requirements apply to you this season.
        </p>
      )}
    </section>
  );
}

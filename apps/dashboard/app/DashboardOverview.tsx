import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarCheck,
  Check,
  Clock3,
  HandHeart,
  Layers3,
  Radio,
} from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Progress } from '@/components/ui/progress';
import type { AttendanceOverview } from '@/lib/attendance';
import { formatBehind } from '@/lib/attendance-format';
import { AttendanceError } from './AttendanceError';
import { CompetitionEligibility } from './CompetitionEligibility';
import { WebAttendance } from './WebAttendance';

type DashboardOverviewProps = {
  firstName: string;
  justOnboarded?: boolean;
  attendance: AttendanceOverview | null;
};
const activityDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'America/New_York',
});

function ProgressRow({
  label,
  hours,
  required,
  outreach = false,
}: {
  label: string;
  hours: number;
  required: number | null;
  outreach?: boolean;
}) {
  const percentage =
    required !== null && required > 0 ? Math.max(0, Math.min(100, (hours / required) * 100)) : null;
  const complete = required !== null && hours >= required;
  const Icon = outreach ? HandHeart : Clock3;
  return (
    <div className="py-6 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40 text-muted-foreground">
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium">{label}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {hours.toFixed(1)}
            {required === null ? ' hours recorded' : ` / ${required} hrs`}
          </p>
        </div>
        {complete ? (
          <Badge variant="secondary">
            <Check aria-hidden="true" />
            Met
          </Badge>
        ) : percentage !== null ? (
          <span className="font-mono text-xs text-muted-foreground">{Math.floor(percentage)}%</span>
        ) : null}
      </div>
      {percentage !== null ? (
        <>
          <Progress
            className="mt-4 h-1.5"
            value={percentage}
            aria-label={`${label} progress`}
            aria-valuetext={`${hours.toFixed(1)} of ${required} hours`}
          />
          <p className="mt-2.5 text-xs text-muted-foreground">
            {complete
              ? 'Season requirement completed'
              : `${Math.max(0, (required ?? 0) - hours).toFixed(1)} hours to go`}
          </p>
        </>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          {required === 0 ? 'No hours required' : 'No requirement configured'}
        </p>
      )}
    </div>
  );
}

type MeetingProgress = NonNullable<AttendanceOverview['progress']>;

function PaceBadge({
  difference,
  remainingSeconds,
}: {
  difference: number;
  remainingSeconds?: number;
}) {
  const behind =
    remainingSeconds === undefined ? Math.max(0, -difference) : remainingSeconds / 3600;
  if (behind > 0) return <Badge variant="outline">{formatBehind(behind, 'hrs')}</Badge>;
  return (
    <Badge variant="secondary">
      {difference > 0 ? `${difference.toFixed(2)} hrs ahead` : 'On track'}
    </Badge>
  );
}

function MeetingPace({
  progress,
  hours,
  expected,
  leadership,
}: {
  progress: MeetingProgress;
  hours: number;
  expected: number | null;
  leadership: boolean;
}) {
  const counts = [
    { label: 'Attended', value: progress.attendedMeetings },
    { label: 'Excused', value: progress.excusedMeetings },
    { label: 'Missed', value: progress.missedMeetings },
  ];
  return (
    <div className="py-6 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40 text-muted-foreground">
          <CalendarCheck aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium">Meetings so far</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {progress.completedMeetings === 0
              ? 'No meetings have finished yet this season.'
              : `${progress.completedMeetings} finished · ${progress.completedMeetingHours.toFixed(1)} hrs`}
          </p>
        </div>
        {expected !== null && progress.completedMeetings > 0 && (
          <PaceBadge difference={hours - expected} remainingSeconds={progress.remainingSeconds} />
        )}
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
        {counts.map(({ label, value }) => (
          <div key={label} className="rounded-lg border px-2 py-2.5">
            <dt className="text-[11px] text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-mono text-base tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {expected !== null ? (
        <p className="mt-2.5 text-xs text-muted-foreground">
          Expected by now: {expected.toFixed(2)} hrs
          {leadership ? ' for the leadership target' : ''}. You have {hours.toFixed(2)}.
        </p>
      ) : null}
    </div>
  );
}

export function DashboardOverview({
  firstName,
  justOnboarded,
  attendance,
}: DashboardOverviewProps) {
  const metrics = [
    {
      label: 'Meeting hours',
      value: attendance?.hours.meeting,
      icon: Clock3,
    },
    {
      label: 'Outreach hours',
      value: attendance?.hours.outreach,
      icon: HandHeart,
    },
    {
      label: 'Total hours',
      value: attendance?.hours.total,
      icon: Layers3,
    },
  ];
  return (
    <div className="min-h-svh bg-background">
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-7xl px-5 py-9 sm:px-8 sm:py-12"
      >
        <section
          aria-labelledby="dashboard-heading"
          className="mb-8 flex flex-wrap items-end justify-between gap-5"
        >
          <div>
            <h1
              id="dashboard-heading"
              className="text-3xl font-semibold tracking-tight sm:text-4xl"
            >
              {justOnboarded ? 'Welcome' : 'Welcome back'}, {firstName}
              <span className="text-muted-foreground">.</span>
            </h1>
          </div>
          {attendance?.season && (
            <p className="text-sm text-muted-foreground">{attendance.season.name}</p>
          )}
        </section>
        {attendance && !attendance.season ? (
          <Alert className="mb-6">
            <AlertDescription>No active season is configured yet.</AlertDescription>
          </Alert>
        ) : (
          <WebAttendance />
        )}
        <section className="grid gap-4 md:grid-cols-3" aria-label="Hours overview">
          {!attendance ? (
            <div className="md:col-span-3">
              <AttendanceError />
            </div>
          ) : null}
          {metrics.map(({ label, value, icon: Icon }) => (
            <Card key={label} className="min-w-0 gap-0">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-sm font-normal text-muted-foreground">
                  <h2>{label}</h2>
                </CardTitle>
                <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <p className="mt-2 text-3xl font-medium tracking-tight tabular-nums">
                  {value?.toFixed(1) ?? '—'}
                  <span className="ml-2 text-sm font-normal tracking-normal text-muted-foreground">
                    hrs
                  </span>
                </p>
              </CardContent>
            </Card>
          ))}
        </section>
        {attendance?.eligibility && (
          <div className="mt-6">
            <CompetitionEligibility overview={attendance} />
          </div>
        )}
        <div className="mt-6 grid items-start gap-6 xl:grid-cols-3">
          <Card
            id="activity"
            aria-labelledby="activity-heading"
            className="scroll-mt-6 gap-0 overflow-hidden py-0 xl:col-span-2"
          >
            <CardHeader className="flex flex-row items-center justify-between gap-4 border-b py-5">
              <div>
                <CardTitle id="activity-heading" className="text-sm">
                  <h2>Recent activity</h2>
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="px-0">
              {attendance && attendance.recentActivity.length > 0 ? (
                <ul className="divide-y">
                  {attendance.recentActivity.map((activity) => {
                    const open = !activity.checkedOutAt;
                    return (
                      <li
                        key={activity.id}
                        className="flex items-center gap-3 px-5 py-5 sm:gap-4 sm:px-6"
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40 text-muted-foreground">
                          {activity.category === 'meeting' ? (
                            <ArrowDownLeft aria-hidden="true" className="size-4" />
                          ) : (
                            <ArrowUpRight aria-hidden="true" className="size-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-medium">{activity.name}</p>
                          <p className="mt-1.5 text-xs text-muted-foreground">
                            <time dateTime={activity.checkedInAt}>
                              {activityDate.format(new Date(activity.checkedInAt))}
                            </time>
                            <span aria-hidden="true"> · </span>
                            {activity.category === 'meeting' ? 'Meeting' : 'Outreach'}
                            {activity.status === 'excused' ? (
                              <>
                                <span aria-hidden="true"> · </span>
                                Excused
                              </>
                            ) : null}
                          </p>
                        </div>
                        {open ? (
                          <Badge variant="secondary" className="shrink-0">
                            <Radio aria-hidden="true" />
                            In progress
                          </Badge>
                        ) : (
                          <span className="shrink-0 text-xs tabular-nums">
                            {activity.hours.toFixed(1)} hrs
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty className="min-h-64 rounded-none">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Clock3 aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyTitle className="text-sm">
                      {attendance ? 'No attendance recorded this season' : 'Activity unavailable'}
                    </EmptyTitle>
                    <EmptyDescription className="max-w-xs text-xs leading-6">
                      {attendance
                        ? 'Your latest meetings and outreach events will show up here after you attend.'
                        : 'Try reloading to see your latest meetings and outreach events.'}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </CardContent>
          </Card>
          <Card
            id="progress"
            aria-labelledby="progress-heading"
            className="scroll-mt-6 gap-0 overflow-hidden py-0"
          >
            <CardHeader className="gap-1.5 border-b py-5">
              <CardTitle id="progress-heading" className="text-sm">
                <h2>Season progress</h2>
              </CardTitle>
              {attendance && !attendance.requirements && (
                <CardDescription className="text-xs leading-5">
                  Requirements appear once your season membership is configured.
                </CardDescription>
              )}
            </CardHeader>
            <CardContent className="divide-y py-6">
              {attendance ? (
                <>
                  {attendance.progress ? (
                    <MeetingPace
                      progress={attendance.progress}
                      hours={attendance.hours.meeting}
                      expected={
                        attendance.requirements
                          ? attendance.progress.expectedHours[
                              attendance.requirements.track ?? 'member'
                            ]
                          : null
                      }
                      leadership={attendance.requirements?.track === 'leadership'}
                    />
                  ) : null}
                  {(!attendance.eligibility || attendance.requirements?.meeting != null) && (
                    <ProgressRow
                      label="Season meeting target"
                      hours={attendance.hours.meeting}
                      required={attendance.requirements?.meeting ?? null}
                    />
                  )}
                  {!attendance.eligibility && (
                    <ProgressRow
                      label="Outreach participation"
                      hours={attendance.hours.outreach}
                      required={attendance.requirements?.outreach ?? null}
                      outreach
                    />
                  )}
                </>
              ) : (
                <p className="py-6 text-sm leading-6 text-muted-foreground">
                  Try reloading to see your progress.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}

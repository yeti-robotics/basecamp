import { Check, ChevronDown, CircleAlert, Clock, X } from 'lucide-react';
import Link from 'next/link';
import { Suspense, use } from 'react';
import { AttendanceCard } from '@/app/AttendanceCard';
import { CompetitionEligibility } from '@/app/CompetitionEligibility';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { attendanceDateTime, meetingDateTime } from '@/lib/absence-requests';
import {
  getAttendanceOverview,
  getAttendanceSession,
  getMeetingHistory,
  getOwnAbsenceRequests,
} from '@/lib/attendance';
import {
  attendanceDay,
  attendanceTime,
  durationParts,
  formatAttendanceHours,
  formatBehind,
  formatDuration,
} from '@/lib/attendance-format';
import { requireMember } from '@/lib/require-member';
import { teamZoneLabel } from '@/lib/team-time-zone';
import { getTeamTimeZone } from '@/lib/team-time-zone-server';
import { RequestAbsence } from './RequestAbsence';
import { RetryAttendance } from './RetryAttendance';

const requestStatus = {
  pending: {
    label: 'Pending review',
    icon: Clock,
    className: 'border-amber-400/25 bg-amber-400/10 text-amber-800 dark:text-amber-200',
  },
  approved: {
    label: 'Approved',
    icon: Check,
    className: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-800 dark:text-emerald-200',
  },
  declined: {
    label: 'Declined',
    icon: X,
    className: 'border-destructive/25 bg-destructive/10 text-destructive',
  },
};

function recordTime(teamZone: string, start: Date, end: Date | null) {
  if (!end) return attendanceTime(teamZone).format(start);
  if (attendanceDay(teamZone).format(start) !== attendanceDay(teamZone).format(end)) {
    return `${attendanceTime(teamZone).format(start)} – ${attendanceDateTime(teamZone).format(end)}`;
  }
  return attendanceTime(teamZone).formatRange(start, end);
}

function HoursValue({ hours }: { hours: number }) {
  const parts = durationParts(hours * 3_600_000);
  const unitClass = 'text-sm font-medium text-muted-foreground';
  if (parts.lessThanMinute)
    return (
      <>
        &lt;1 <span className={unitClass}>min</span>
      </>
    );
  return (
    <>
      {(parts.hours > 0 || parts.minutes === 0) && (
        <>
          {parts.hours} <span className={unitClass}>h</span>
        </>
      )}
      {parts.hours > 0 && parts.minutes > 0 && ' '}
      {parts.minutes > 0 && (
        <>
          {parts.minutes} <span className={unitClass}>min</span>
        </>
      )}
    </>
  );
}

export const metadata = { title: 'My attendance | Basecamp' };

export default async function MyAttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  await requireMember();
  const query = Number((await searchParams).page);
  const page = Number.isSafeInteger(query) && query > 0 && query <= 1_000_000 ? query : 1;

  const overview = getAttendanceOverview();
  const session = getAttendanceSession();
  const history = getMeetingHistory(page);
  const absences = getOwnAbsenceRequests();

  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page @container grid gap-8">
      <h1 className="text-3xl font-semibold tracking-tight">My attendance</h1>
      <div className="grid rounded-xl border bg-card @min-[39rem]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <AttendanceCard
          session={session}
          className="min-w-0 gap-4 rounded-none bg-transparent py-5 ring-0 [--card-spacing:--spacing(5)]"
        />
        <Suspense
          fallback={
            <p role="status" className="p-5 text-sm">
              Loading meeting hours…
            </p>
          }
        >
          <MeetingHours data={overview} />
        </Suspense>
      </div>
      <Suspense fallback={null}>
        <Eligibility data={overview} />
      </Suspense>
      <Suspense fallback={<p role="status">Loading absence requests…</p>}>
        <Absences data={absences} />
      </Suspense>
      <div id="history" className="scroll-mt-4">
        <Suspense key={page} fallback={<p role="status">Loading attendance history…</p>}>
          <History data={history} page={page} />
        </Suspense>
      </div>
    </main>
  );
}

type OverviewProps = { data: ReturnType<typeof getAttendanceOverview> };

function Eligibility({ data }: OverviewProps) {
  const overview = use(data);
  return overview && <CompetitionEligibility overview={overview} />;
}

function MeetingHours({ data }: OverviewProps) {
  const overview = use(data);
  const track = overview?.requirements?.track ?? 'member';
  const required = overview?.progress?.expectedHours[track];
  return (
    <section
      aria-labelledby="my-hours"
      className="grid min-w-0 content-start gap-3.5 border-t p-5 @min-[39rem]:border-l @min-[39rem]:border-t-0"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="my-hours" className="text-base font-semibold tracking-tight">
          Meeting hours
        </h2>
        {overview?.season && (
          <p className="text-xs text-muted-foreground">{overview.season.name}</p>
        )}
      </div>
      {overview?.season ? (
        <div className="grid gap-1.5 tabular-nums">
          <p className="text-3xl font-semibold leading-none tracking-tight">
            <HoursValue hours={overview.hours.meeting} />
          </p>
          {required != null && (
            <p className="text-xs text-muted-foreground">
              {formatAttendanceHours(required)} required to date
              {overview.progress?.remainingSeconds
                ? ` · ${formatBehind(overview.progress.remainingSeconds / 3600)}`
                : null}
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-sm text-muted-foreground">
            {overview ? 'There is no active season.' : 'Your hours are temporarily unavailable.'}
          </p>
          {!overview && <RetryAttendance label="Retry loading hours" />}
        </div>
      )}
    </section>
  );
}

function Absences({ data }: { data: ReturnType<typeof getOwnAbsenceRequests> }) {
  const absences = use(data);
  const teamZone = use(getTeamTimeZone());
  return (
    <section aria-labelledby="my-absences" className="grid gap-2">
      <h2 id="my-absences" className="text-lg font-semibold tracking-tight">
        Absence requests
      </h2>
      {!absences ? (
        <Alert className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
          <CircleAlert aria-hidden="true" />
          <AlertDescription className="grow">Couldn’t load absence requests.</AlertDescription>
          <RetryAttendance label="Retry loading absence requests" />
        </Alert>
      ) : (
        <>
          {absences.canRequest && absences.meetings.length > 0 ? (
            <details className="group rounded-lg border">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                Request an absence
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 text-muted-foreground group-open:rotate-180"
                />
              </summary>
              <div className="border-t p-3 sm:p-4">
                <RequestAbsence meetings={absences.meetings} />
              </div>
            </details>
          ) : null}
          {absences.requests.length ? (
            <ul className="divide-y rounded-xl border">
              {absences.requests.map((request) => {
                const {
                  label,
                  icon: Icon,
                  className,
                } = requestStatus[request.decision ?? 'pending'];
                return (
                  <li key={request.id} className="grid gap-2.5 p-4 sm:px-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="wrap-anywhere text-sm font-medium">{request.eventName}</p>
                        <p className="text-xs text-muted-foreground">
                          {meetingDateTime(request, teamZone)}
                        </p>
                      </div>
                      <Badge variant="outline" className={className}>
                        <Icon aria-hidden="true" />
                        {label}
                      </Badge>
                    </div>
                    <dl>
                      <dt className="text-xs text-muted-foreground">Reason</dt>
                      <dd className="mt-0.5 whitespace-pre-wrap wrap-anywhere text-sm">
                        {request.reason}
                      </dd>
                    </dl>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">You haven’t submitted any requests.</p>
          )}
          {(!absences.canRequest || absences.meetings.length === 0) && (
            <p className="text-sm text-muted-foreground">
              {absences.canRequest
                ? 'No meetings are currently eligible for an absence request.'
                : 'An active season membership is required to request an absence.'}
            </p>
          )}
        </>
      )}
    </section>
  );
}

type HistoryRecord = NonNullable<Awaited<ReturnType<typeof getMeetingHistory>>>['records'][number];

function groupHistoryByDay(teamZone: string, records: HistoryRecord[]) {
  const days = new Map<string, HistoryRecord[]>();
  for (const record of records) {
    const date = attendanceDay(teamZone).format(new Date(record.checkedInAt));
    const sameDay = days.get(date);
    if (sameDay) sameDay.push(record);
    else days.set(date, [record]);
  }
  return days;
}

function History({ data, page }: { data: ReturnType<typeof getMeetingHistory>; page: number }) {
  const history = use(data);
  const teamZone = use(getTeamTimeZone());
  const days = groupHistoryByDay(teamZone, history?.records ?? []);

  return (
    <section aria-labelledby="my-history" className="grid scroll-mt-4 gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="my-history" className="text-lg font-semibold tracking-tight">
          Attendance history
        </h2>
        {!!history?.records.length && (
          <p className="text-xs text-muted-foreground">All times {teamZoneLabel(teamZone)}</p>
        )}
      </div>
      {days.size ? (
        <div className="divide-y overflow-hidden rounded-xl border">
          {[...days.entries()].map(([date, records]) => (
            <div key={date}>
              <h3 className="bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground sm:px-5">
                {date}
              </h3>
              <ul className="divide-y">
                {records.map((record) => {
                  const start = new Date(record.checkedInAt);
                  const end = record.checkedOutAt ? new Date(record.checkedOutAt) : null;
                  const status = record.cancelled
                    ? 'Cancelled'
                    : record.status === 'excused'
                      ? 'Excused'
                      : end
                        ? null
                        : record.session === 'missing'
                          ? 'Missing sign-out'
                          : 'Signed in';
                  return (
                    <li
                      key={record.id}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 sm:px-5"
                    >
                      <div className="grid gap-0.5">
                        <p className="text-sm font-medium tabular-nums">
                          {recordTime(teamZone, start, end)}
                        </p>
                        <p className="wrap-anywhere text-xs text-muted-foreground">
                          {record.name ?? 'Team meeting'}
                        </p>
                      </div>
                      {status ? (
                        <Badge variant="outline">{status}</Badge>
                      ) : (
                        end && (
                          <p className="text-sm font-medium tabular-nums">
                            {formatDuration(end.getTime() - start.getTime())}
                          </p>
                        )
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      ) : history ? (
        <p className="rounded-lg border px-3 py-4 text-sm text-muted-foreground">
          {page === 1
            ? 'Your signed-in sessions and excused meetings will appear here.'
            : 'There are no records on this page.'}
        </p>
      ) : (
        <Alert className="border-border">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>Couldn’t load attendance history.</AlertTitle>
          <AlertDescription>
            <RetryAttendance label="Retry loading history" />
          </AlertDescription>
        </Alert>
      )}
      {history && (page > 1 || history.hasMore) && (
        <nav aria-label="Attendance history pages" className="flex flex-wrap gap-5 text-sm">
          {page > 1 && (
            <Link
              className="inline-flex min-h-11 items-center underline underline-offset-4"
              href={`/my-attendance?page=${page - 1}#history`}
            >
              Newer records
            </Link>
          )}
          {history.hasMore && (
            <Link
              className="inline-flex min-h-11 items-center underline underline-offset-4"
              href={`/my-attendance?page=${page + 1}#history`}
            >
              Older records
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}

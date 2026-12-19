import { Suspense, use } from 'react';
import { meetingDateTime } from '@/lib/absence-requests';
import { getMemberProgress, getPendingAbsenceRequests, type Progress } from '@/lib/attendance';
import { formatBehind } from '@/lib/attendance-format';
import { requireMember } from '@/lib/require-member';
import { getTeamTimeZone } from '@/lib/team-time-zone-server';
import { ProgressTable } from './ProgressTable';
import { ReviewAbsence } from './ReviewAbsence';

export const metadata = { title: 'Member progress | Basecamp' };

export default async function MemberProgressPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  await requireMember();
  const all = (await searchParams).view === 'all';
  const report = await getMemberProgress();
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page @container">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Member progress</h1>
        {report.status === 'ok' && (
          <span className="text-sm text-muted-foreground">{report.members.length} active</span>
        )}
      </header>
      {report.status !== 'ok' ? (
        <p className="mt-6">
          {report.status === 'forbidden'
            ? 'This report is available to mentors and Team Admins.'
            : 'Attendance could not be loaded. Reload the page to try again.'}
        </p>
      ) : (
        <>
          <Suspense
            fallback={
              <p role="status" className="mt-2 text-sm">
                Loading pending requests…
              </p>
            }
          >
            <PendingRequests data={getPendingAbsenceRequests()} members={report.members} />
          </Suspense>
          <ProgressTable members={report.members} all={all} />
        </>
      )}
    </main>
  );
}

function PendingRequests({
  data,
  members,
}: {
  data: ReturnType<typeof getPendingAbsenceRequests>;
  members: Progress[];
}) {
  const pending = use(data);
  const teamZone = use(getTeamTimeZone());
  const standings = new Map(members.map((member) => [member.id, member.behind]));
  return (
    <section
      className={
        pending?.length === 0
          ? 'mt-2 flex flex-wrap gap-x-2 text-sm text-muted-foreground'
          : 'mt-5 space-y-3'
      }
      aria-labelledby="pending-absences"
    >
      <h2
        id="pending-absences"
        className={pending?.length === 0 ? 'sr-only' : 'text-base font-semibold'}
      >
        Pending absence requests
      </h2>
      {pending?.length ? (
        <ul className="divide-y rounded-xl border bg-card">
          {pending.map((request) => {
            const behind = standings.get(request.userId);
            return (
              <li key={request.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
                <div className="min-w-0">
                  <p className="font-medium">{request.preferredName?.trim() || request.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {request.eventName} · {meetingDateTime(request, teamZone)}
                  </p>
                  {behind !== undefined && (
                    <p className="text-sm">{behind ? formatBehind(behind) : 'On track'}</p>
                  )}
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm">{request.reason}</p>
                </div>
                <ReviewAbsence id={request.id} />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {pending ? 'No pending requests.' : 'Absence requests are temporarily unavailable.'}
        </p>
      )}
    </section>
  );
}

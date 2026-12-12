import { headers } from 'next/headers';
import { attendanceDateTime, type PendingAbsenceRequest } from '@/lib/absence-requests';
import { formatBehind } from '@/lib/attendance-format';
import { requireMember } from '@/lib/require-member';
import { type Progress, ProgressTable } from './ProgressTable';
import { ReviewAbsence } from './ReviewAbsence';

export const metadata = { title: 'Member progress | Basecamp' };

export default async function MemberProgressPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  await requireMember();
  const all = (await searchParams).view === 'all';
  const cookie = (await headers()).get('cookie') ?? '';
  const response = await fetch(
    `${process.env.API_INTERNAL_URL ?? 'http://localhost:8000'}/api/attendance/member-progress`,
    {
      headers: { cookie },
      cache: 'no-store',
    },
  );
  const members: Progress[] = response.ok ? await response.json() : [];
  const pending = response.ok ? await getPendingRequests(cookie) : null;
  const standings = new Map(members.map((member) => [member.id, member.behind]));
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page @container">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Member progress</h1>
        {response.ok && (
          <span className="text-sm text-muted-foreground">{members.length} active</span>
        )}
      </header>
      {!response.ok ? (
        <p className="mt-6">
          {response.status === 403
            ? 'This report is available to mentors and Team Admins.'
            : 'Attendance could not be loaded. Reload the page to try again.'}
        </p>
      ) : (
        <>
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
                    <li
                      key={request.id}
                      className="flex flex-wrap items-start justify-between gap-4 p-4"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">
                          {request.preferredName?.trim() || request.name}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {request.eventName} ·{' '}
                          {attendanceDateTime.format(new Date(request.startsAt))}
                        </p>
                        {behind !== undefined && (
                          <p className="text-sm">{behind ? formatBehind(behind) : 'On track'}</p>
                        )}
                        <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                          {request.reason}
                        </p>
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
          <ProgressTable members={members} all={all} />
        </>
      )}
    </main>
  );
}

async function getPendingRequests(cookie: string): Promise<PendingAbsenceRequest[] | null> {
  try {
    const response = await fetch(
      `${process.env.API_INTERNAL_URL ?? 'http://localhost:8000'}/api/attendance/absence-requests/pending`,
      { headers: { cookie }, cache: 'no-store' },
    );
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

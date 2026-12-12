import { headers } from 'next/headers';
import Link from 'next/link';
import { attendanceDateTime, type PendingAbsenceRequest } from '@/lib/absence-requests';
import { formatBehind } from '@/lib/attendance-format';
import { requireMember } from '@/lib/require-member';
import { ReviewAbsence } from './ReviewAbsence';

type Progress = {
  id: string;
  name: string;
  leader: boolean;
  earned: number;
  required: number;
  behind: number;
};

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
  const visible = all ? members : members.filter((member) => member.behind > 0);
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page">
      <h1 className="text-3xl font-semibold tracking-tight">Member progress</h1>
      {!response.ok ? (
        <p className="mt-6">
          {response.status === 403
            ? 'This report is available to mentors and Team Admins.'
            : 'Attendance could not be loaded. Reload the page to try again.'}
        </p>
      ) : (
        <>
          <section aria-labelledby="pending-absences" className="mt-8 space-y-3">
            <h2 id="pending-absences" className="text-xl font-semibold">
              Pending absence requests
            </h2>
            {pending?.length ? (
              <ul className="divide-y rounded-lg border">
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
          <h2 className="mt-8 text-xl font-semibold">Meeting attendance</h2>
          <nav aria-label="Attendance report views" className="my-5 flex gap-5">
            <Link
              className="aria-[current=page]:underline"
              aria-current={!all ? 'page' : undefined}
              href="/reports/member-progress"
            >
              Behind schedule
            </Link>
            <Link
              className="aria-[current=page]:underline"
              aria-current={all ? 'page' : undefined}
              href="/reports/member-progress?view=all"
            >
              All members
            </Link>
          </nav>
          {visible.length === 0 ? (
            <p>
              {!members.length ? 'No active students this season.' : 'All students are on track.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="border-b text-left">
                    <th className="py-3">Member</th>
                    <th>Role</th>
                    <th className="text-right">Earned</th>
                    <th className="text-right">Required to date</th>
                    <th className="text-right">Standing</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((member) => (
                    <tr key={member.id} className="border-b">
                      <th scope="row" className="py-3 pr-3 text-left font-medium">
                        {member.name}
                      </th>
                      <td>{member.leader ? 'Student leader' : 'Student'}</td>
                      <td className="text-right">{member.earned} h</td>
                      <td className="text-right">{member.required} h</td>
                      <td className="pl-3 text-right">
                        {member.behind ? formatBehind(member.behind) : 'On track'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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

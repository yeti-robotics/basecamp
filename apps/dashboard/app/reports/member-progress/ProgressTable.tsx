'use client';

import { Search } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { MemberAvatar } from '@/app/roster/MemberAvatar';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatBehind } from '@/lib/attendance-format';
import { displayActual, type RosterEligibility } from '@/lib/eligibility';

export type Progress = {
  id: string;
  name: string;
  leader: boolean;
  earned: number;
  required: number;
  behind: number;
  eligibility?: RosterEligibility;
};

function Target({
  eligibility,
  metric,
}: {
  eligibility?: RosterEligibility;
  metric: 'attendance' | 'outreach';
}) {
  const rule = eligibility?.results.find((result) => result.metric === metric);
  const attendance = metric === 'attendance';
  if (!eligibility) return <span className="text-muted-foreground">Unavailable</span>;
  if (!rule) return <span className="text-muted-foreground">Not required</span>;
  if (attendance && eligibility.noMeetings)
    return <span className="text-muted-foreground">None due</span>;
  return (
    <>
      <span className={rule.met ? '' : 'font-medium text-amber-800 dark:text-amber-200'}>
        {displayActual(rule)}
        {attendance && '%'}
      </span>
      <span className="text-muted-foreground">
        {' '}
        / {rule.threshold}
        {attendance ? '%' : ' h'}
      </span>
      <span className="sr-only">{rule.met ? ' Met' : ' Short'}</span>
    </>
  );
}

export function ProgressTable({ members, all }: { members: Progress[]; all: boolean }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const query = search.trim().toLowerCase();
  const group = all ? members : members.filter((member) => member.behind > 0);
  const visible = group.filter(
    (member) =>
      member.name.toLowerCase().includes(query) &&
      (status === 'all' || member.eligibility?.eligible === (status === 'eligible')),
  );
  const showEligibility = members.some((member) => member.eligibility);
  const tab =
    'rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm';
  return (
    <section aria-label="Meeting attendance" className="mt-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search
            aria-hidden
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Search members"
            placeholder="Search members"
            className="h-9 pl-9"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {showEligibility && (
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger
              aria-label="Filter by eligibility"
              className="h-9 w-fit min-w-28 text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Eligibility</SelectItem>
              <SelectItem value="eligible">Eligible</SelectItem>
              <SelectItem value="ineligible">Ineligible</SelectItem>
            </SelectContent>
          </Select>
        )}
        <nav aria-label="Attendance report views" className="flex rounded-lg bg-muted p-1">
          <Link
            className={tab}
            aria-current={!all ? 'page' : undefined}
            href="/reports/member-progress"
          >
            Behind schedule
          </Link>
          <Link
            className={tab}
            aria-current={all ? 'page' : undefined}
            href="/reports/member-progress?view=all"
          >
            All members
          </Link>
        </nav>
      </div>
      <p role="status" className="my-2 text-xs text-muted-foreground">
        Showing {visible.length} of {members.length} members
      </p>
      <div className="overflow-hidden rounded-xl border bg-card">
        {!visible.length ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {!members.length
              ? 'No active students this season.'
              : !group.length
                ? 'All students are on track.'
                : 'No matching members.'}
          </p>
        ) : (
          <table className="w-full text-left text-sm tabular-nums @max-4xl:block">
            <caption className="sr-only">Meeting attendance</caption>
            <thead className="bg-muted/40 text-xs text-muted-foreground @max-4xl:sr-only">
              <tr className="border-b [&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                <th>Member</th>
                <th className="text-right">Meeting hours / due</th>
                <th className="text-right">Standing</th>
                {showEligibility && (
                  <>
                    <th className="text-right">Attendance / target</th>
                    <th className="text-right">Outreach / target</th>
                    <th>Eligibility</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="@max-4xl:block">
              {visible.map((member) => (
                <tr
                  key={member.id}
                  className="border-b last:border-0 hover:bg-muted/30 @max-4xl:grid @max-4xl:grid-cols-2 @max-4xl:gap-y-3 @max-4xl:p-4 @4xl:h-16 @4xl:[&>*]:px-4 @4xl:[&>*]:py-2"
                >
                  <th
                    scope="row"
                    className={
                      showEligibility ? 'min-w-0 font-medium' : 'col-span-2 min-w-0 font-medium'
                    }
                  >
                    <div className="flex items-center gap-3">
                      <MemberAvatar member={member} className="size-8 @max-sm:hidden" />
                      <div className="min-w-0">
                        <div className="wrap-anywhere">{member.name}</div>
                        <div className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                          <span
                            aria-hidden
                            className={
                              member.leader
                                ? 'size-1.5 rounded-full bg-violet-400'
                                : 'size-1.5 rounded-full bg-sky-400'
                            }
                          />
                          {member.leader ? 'Student leader' : 'Student'}
                        </div>
                      </div>
                    </div>
                  </th>
                  <td className="@4xl:text-right">
                    <span className="block text-xs text-muted-foreground @4xl:hidden">
                      Meeting hours / due
                    </span>
                    {member.earned}{' '}
                    <span className="text-muted-foreground">
                      / <span>{member.required} h</span>
                    </span>
                  </td>
                  <td className="text-right">
                    <span className="block text-xs text-muted-foreground @4xl:hidden">
                      Standing
                    </span>
                    <span>{member.behind ? formatBehind(member.behind) : 'On track'}</span>
                  </td>
                  {showEligibility && (
                    <>
                      <td className="@4xl:text-right">
                        <span className="block text-xs text-muted-foreground @4xl:hidden">
                          Attendance / target
                        </span>
                        <Target eligibility={member.eligibility} metric="attendance" />
                      </td>
                      <td className="text-right">
                        <span className="block text-xs text-muted-foreground @4xl:hidden">
                          Outreach / target
                        </span>
                        <Target eligibility={member.eligibility} metric="outreach" />
                      </td>
                      <td className="@max-4xl:col-start-2 @max-4xl:row-start-1 @max-4xl:self-center @max-4xl:text-right">
                        {member.eligibility ? (
                          <>
                            <Badge
                              variant="outline"
                              className={
                                member.eligibility.eligible
                                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                                  : 'border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                              }
                            >
                              {member.eligibility.eligible ? 'Eligible' : 'Ineligible'}
                            </Badge>
                            {member.eligibility.override !== null && (
                              <span className="block text-xs text-muted-foreground">
                                Admin override
                              </span>
                            )}
                          </>
                        ) : (
                          'Unavailable'
                        )}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

'use client';

import type { AttendanceSnapshot } from '@repo/contracts/attendance';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { attendanceDateTime } from '@/lib/absence-requests';
import { attendanceTime, formatDuration } from '@/lib/attendance-format';
import { dateFormatterByZone } from '@/lib/team-time-zone';
import { useLiveQuery } from '@/lib/use-live-query';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';
import { TimePicker } from './TimePicker';

const clock = dateFormatterByZone('en-US', { timeStyle: 'medium' });
const day = dateFormatterByZone('en-US', { dateStyle: 'short' });

const messages = {
  invalid: 'Choose a valid past time in the team time zone.',
  forbidden: 'Only mentors and Team Admins can view team attendance.',
  unavailable: 'Attendance is unavailable. Reload to try again.',
};

export function Roster({
  initial,
  at,
}: {
  initial: AttendanceSnapshot | keyof typeof messages;
  at?: string;
}) {
  const [search, setSearch] = useState('');
  const live = at === undefined;
  const seed = live && typeof initial !== 'string' ? initial : undefined;
  const { query } = useLiveQuery<AttendanceSnapshot>({
    resource: 'attendance-present',
    enabled: !!seed,
    interval: 5000,
    initialData: seed,
    updatedAt: seed && Date.parse(seed.at),
    async read(signal) {
      const response = await fetch('/api/attendance/records/present', {
        cache: 'no-store',
        signal,
      });
      if (!response.ok) throw new Error('Attendance unavailable');
      return response.json();
    },
  });
  const snapshot = live ? query.data : initial;
  return (
    <>
      <header className="flex flex-wrap items-center gap-3 sm:gap-2">
        {initial !== 'forbidden' && (
          <>
            <div className={`relative min-w-0 flex-1 ${live ? '' : 'max-sm:basis-full'}`}>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
              />
              <Input
                id="member-search"
                aria-label="Find a person"
                type="search"
                placeholder="Find a person"
                autoComplete="off"
                className="h-11 pl-10 sm:h-10"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <TimePicker
              key={at}
              live={live}
              instant={
                typeof initial !== 'string' && typeof snapshot === 'object'
                  ? snapshot.at
                  : undefined
              }
            />
            {!live && (
              <Button asChild variant="outline" className="h-11 px-4 sm:h-10">
                <Link href="/attendance/present" prefetch={false}>
                  Go live
                </Link>
              </Button>
            )}
          </>
        )}
      </header>
      <Link
        href="/attendance"
        prefetch={false}
        className="float-right ml-3 inline-flex min-h-14 items-center text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground sm:min-h-10 sm:text-xs"
      >
        Attendance records
      </Link>
      {typeof initial === 'string' ? (
        <p role="alert" className="py-3 text-sm">
          {messages[initial]}
        </p>
      ) : !snapshot ||
        typeof snapshot === 'string' ||
        (live && (query.isError || query.isPaused)) ? (
        <p role="alert" className="py-3 text-sm">
          Live attendance is unavailable. Retrying automatically…
        </p>
      ) : (
        <Matches snapshot={snapshot} search={search} live={live} />
      )}
    </>
  );
}

function Matches({
  snapshot,
  search,
  live,
}: {
  snapshot: AttendanceSnapshot;
  search: string;
  live: boolean;
}) {
  const { teamZone, zoneLabel } = useTeamTimeZone();
  const time = Date.parse(snapshot.at);
  const date = day(teamZone).format(time);
  const term = search.trim().toLowerCase();
  const members = snapshot.members
    .filter((member) => member.name.toLowerCase().includes(term))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <div className="mb-2 flex min-h-14 sm:mb-0 sm:min-h-10 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
        <h2 aria-live="polite" className="font-semibold">
          {term ? `${members.length} ${members.length === 1 ? 'match' : 'matches'} · ` : ''}
          {snapshot.members.length} signed in
        </h2>
        {live && (
          <span className="max-sm:sr-only text-xs text-muted-foreground tabular-nums">
            Updated {clock(teamZone).format(time)} {zoneLabel}
          </span>
        )}
      </div>
      {members.length === 0 ? (
        <p role="status" className="clear-both border-t py-6 text-center text-muted-foreground">
          {term ? 'No matching sign-in' : 'No one signed in at this time.'}
        </p>
      ) : (
        <ul className="clear-both">
          {members.map((member) => {
            const start = Date.parse(member.checkedInAt);
            const arrival =
              day(teamZone).format(start) === date
                ? attendanceTime(teamZone).format(start)
                : attendanceDateTime(teamZone).format(start);
            return (
              <li
                key={member.id}
                className="flex min-h-12 items-center gap-3 border-t py-1.5 text-[15px] sm:min-h-10 sm:gap-2.5 sm:py-1 sm:text-sm"
              >
                <span
                  aria-hidden="true"
                  className="grid size-8 sm:size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium text-muted-foreground"
                >
                  {member.name
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part[0])
                    .join('')
                    .toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 font-medium wrap-anywhere">{member.name}</span>
                <time
                  dateTime={member.checkedInAt}
                  title={formatDuration(time - start)}
                  className="text-[13px] sm:text-xs text-muted-foreground tabular-nums"
                >
                  In {arrival}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

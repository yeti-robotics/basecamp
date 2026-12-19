'use client';

import type { MeetingPreview, PublishResult, ScheduleBreak } from '@repo/contracts/events';
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  Coffee,
  Pencil,
  Repeat2,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useMemo, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { dateFormatterByZone } from '@/lib/team-time-zone';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';

export type { MeetingPreview } from '@repo/contracts/events';

type Meeting = MeetingPreview['meetings'][number];

type TimelineEntry =
  | { date: string; kind: 'meeting'; meeting: Meeting }
  | { date: string; kind: 'break'; item: ScheduleBreak };

const buttonStyle = 'min-h-11 motion-reduce:transition-none';
const clock = dateFormatterByZone('en-US', {
  hour: 'numeric',
  minute: '2-digit',
});
const month = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const day = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
const date = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const countLabel = (count: number) => `${count} ${count === 1 ? 'meeting' : 'meetings'}`;

function groupSchedule(preview: MeetingPreview) {
  const entries: TimelineEntry[] = [
    ...preview.meetings.map((meeting) => ({
      date: meeting.date,
      kind: 'meeting' as const,
      meeting,
    })),
    ...preview.breaks.map((item) => ({ date: item.startsOn, kind: 'break' as const, item })),
  ];
  entries.sort((a, b) => a.date.localeCompare(b.date));

  const months = new Map<
    string,
    { entries: TimelineEntry[]; meetingCount: number; hasScheduleChange: boolean }
  >();
  const periods = new Map<number, { startsAt: string; count: number; followsPrior: boolean }>();
  let scheduled = 0;

  for (const entry of entries) {
    const key = entry.date.slice(0, 7);
    const group = months.get(key) ?? { entries: [], meetingCount: 0, hasScheduleChange: false };
    group.entries.push(entry);
    months.set(key, group);

    if (entry.kind === 'meeting') {
      const { meeting } = entry;
      const period = periods.get(meeting.period);
      if (period) {
        period.count += 1;
      } else {
        const followsPrior = periods.size > 0;
        periods.set(meeting.period, { startsAt: meeting.startsAt, count: 1, followsPrior });
        group.hasScheduleChange ||= followsPrior;
      }
      group.meetingCount += 1;
      scheduled += Number(meeting.alreadyScheduled);
    }
  }

  return { months, periods, scheduled };
}

function ScheduleDetails({ preview }: { preview: MeetingPreview }) {
  const first = preview.meetings[0];
  const last = preview.meetings.at(-1);

  return (
    <div className="min-w-0 space-y-3">
      <h2 className="wrap-anywhere text-xl font-semibold tracking-tight">{preview.name}</h2>
      <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
        {first && last && (
          <div>
            <dt className="text-muted-foreground">Date range</dt>
            <dd className="font-medium">
              {date.formatRange(new Date(first.date), new Date(last.date))}
            </dd>
          </div>
        )}
        <div className="min-w-0">
          <dt className="text-muted-foreground">Location</dt>
          <dd className="wrap-anywhere font-medium">{preview.location}</dd>
        </div>
      </dl>
    </div>
  );
}

function CalendarLink({ firstMeeting }: { firstMeeting?: Meeting }) {
  return (
    <Button asChild className={buttonStyle}>
      <Link href={firstMeeting ? `/events?date=${firstMeeting.date}` : '/events'}>
        View calendar <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  );
}

function useScheduleHeading() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  return heading;
}

export function SchedulePreview({
  preview,
  pending,
  feedback,
  onPublish,
  onEdit,
}: {
  preview: MeetingPreview;
  pending: boolean;
  feedback: ReactNode;
  onPublish: () => void;
  onEdit: () => void;
}) {
  const { teamZone, zoneName } = useTeamTimeZone();
  const heading = useScheduleHeading();
  const { months, periods, scheduled } = useMemo(() => groupSchedule(preview), [preview]);
  const pendingCount = preview.meetings.length - scheduled;
  const expandAllMonths = preview.meetings.length <= 20;

  return (
    <section className="space-y-6" aria-labelledby="review-meetings">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1
          ref={heading}
          tabIndex={-1}
          id="review-meetings"
          className="text-3xl font-semibold tracking-tight"
        >
          Review meeting dates
        </h1>
        <Button
          type="button"
          variant="outline"
          className={buttonStyle}
          disabled={pending}
          onClick={onEdit}
        >
          <Pencil aria-hidden="true" /> Edit schedule
        </Button>
      </header>

      <div className="divide-y rounded-xl border bg-card">
        <div className="grid gap-5 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:p-5">
          <ScheduleDetails preview={preview} />
          <div className="rounded-lg border border-primary/25 bg-primary/10 px-4 py-3 text-sm tabular-nums">
            <p className="text-lg font-semibold">{countLabel(pendingCount)} to publish</p>
            {scheduled > 0 && (
              <p className="text-muted-foreground">{scheduled} already on the calendar</p>
            )}
          </div>
        </div>
        <ul
          aria-label="Meetings by schedule period"
          className="flex flex-wrap gap-x-6 gap-y-2 px-4 py-3 text-sm sm:px-5"
        >
          {Array.from(periods, ([period, { count }]) => (
            <li key={period} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium">Schedule period {period}</span>
              <span className="text-muted-foreground">{countLabel(count)}</span>
            </li>
          ))}
        </ul>
      </div>

      <section aria-labelledby="schedule-timeline" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-1">
          <h2 id="schedule-timeline" className="text-lg font-semibold">
            Schedule by month
          </h2>
          <p className="text-sm text-muted-foreground">{zoneName}</p>
        </div>
        {Array.from(months, ([key, group], index) => {
          const breakCount = group.entries.length - group.meetingCount;
          return (
            <details
              key={key}
              open={expandAllMonths || index === 0}
              className="group rounded-xl border bg-card"
            >
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 hover:bg-muted/55 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5 [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-semibold">{month.format(new Date(`${key}-01`))}</span>
                  <span className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground tabular-nums">
                    <span>{countLabel(group.meetingCount)}</span>
                    {breakCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{breakCount === 1 ? '1 break' : `${breakCount} breaks`}</span>
                      </>
                    )}
                  </span>
                  {group.hasScheduleChange && (
                    <span className="rounded-sm bg-primary/15 px-1.5 py-0.5 text-xs font-semibold group-open:hidden">
                      New schedule period
                    </span>
                  )}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <ol className="divide-y border-t">
                {group.entries.map((entry) => {
                  if (entry.kind === 'break') {
                    const { item } = entry;
                    return (
                      <li
                        key={JSON.stringify(item)}
                        className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 bg-muted/50 px-4 py-2.5 text-sm sm:px-5"
                      >
                        <span className="flex min-w-0 items-center gap-2 font-medium">
                          <Coffee
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span className="wrap-anywhere">{item.name}</span>
                          <span className="sr-only"> (break)</span>
                        </span>
                        <span className="text-muted-foreground">
                          {date.formatRange(new Date(item.startsOn), new Date(item.endsOn))}
                        </span>
                      </li>
                    );
                  }

                  const { meeting } = entry;
                  const period = periods.get(meeting.period)!;
                  const isScheduleChange =
                    period.followsPrior && meeting.startsAt === period.startsAt;
                  return (
                    <li key={meeting.startsAt}>
                      {isScheduleChange && (
                        <div className="flex items-start gap-2 border-b border-primary/25 bg-primary/12 px-4 py-2.5 text-sm sm:px-5">
                          <Repeat2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                            <span className="font-semibold">Schedule change</span>
                            <span>First meeting of schedule period {meeting.period}</span>
                          </div>
                        </div>
                      )}
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm sm:px-5">
                        <time className="font-medium" dateTime={meeting.date}>
                          {day.format(new Date(meeting.date))}
                        </time>
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <span className="text-muted-foreground tabular-nums">
                            {clock(teamZone).format(new Date(meeting.startsAt))} –{' '}
                            {clock(teamZone).format(new Date(meeting.endsAt))}
                          </span>
                          {scheduled > 0 && (
                            <span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                              {meeting.alreadyScheduled ? 'On calendar' : 'To publish'}
                            </span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </details>
          );
        })}
      </section>

      <div className="space-y-3 border-t pt-5">
        {feedback}
        {pendingCount > 0 ? (
          <Button type="button" className={buttonStyle} disabled={pending} onClick={onPublish}>
            <CalendarDays aria-hidden="true" />
            {pending ? 'Publishing…' : `Publish ${countLabel(pendingCount)}`}
          </Button>
        ) : (
          <CalendarLink firstMeeting={preview.meetings[0]} />
        )}
      </div>
    </section>
  );
}

export function SchedulePublished({
  published,
  alreadyScheduled,
  preview,
}: PublishResult & { preview: MeetingPreview }) {
  const heading = useScheduleHeading();

  return (
    <section
      aria-labelledby="published-meetings"
      className="space-y-5 rounded-xl border bg-card p-5 sm:p-6"
    >
      <header className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-emerald-600/10 text-emerald-700 dark:text-emerald-300">
          <Check className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1">
          <h1
            ref={heading}
            tabIndex={-1}
            id="published-meetings"
            className="text-2xl font-semibold tracking-tight sm:text-3xl"
          >
            {published ? `${countLabel(published)} published` : 'Meetings already scheduled'}
          </h1>
          {alreadyScheduled > 0 && (
            <p className="text-sm text-muted-foreground">
              {countLabel(alreadyScheduled)} already on the calendar.
            </p>
          )}
        </div>
      </header>
      <div className="rounded-lg border bg-muted/30 p-4">
        <ScheduleDetails preview={preview} />
      </div>
      <p className="text-sm text-muted-foreground">
        You can edit or cancel individual meetings from the event list.
      </p>
      <CalendarLink firstMeeting={preview.meetings[0]} />
    </section>
  );
}

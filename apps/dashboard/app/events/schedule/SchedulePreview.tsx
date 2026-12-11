'use client';

import { CalendarDays, Check, Coffee } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';

type Meeting = {
  date: string;
  startsAt: string;
  endsAt: string;
  period: number;
  alreadyScheduled: boolean;
};

export type MeetingPreview = {
  name: string;
  location: string;
  meetings: Meeting[];
  breaks: { name: string; startsOn: string; endsOn: string }[];
};

const buttonStyle = 'min-h-11 motion-reduce:transition-none';
const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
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
const breakDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const countLabel = (count: number) => `${count} ${count === 1 ? 'meeting' : 'meetings'}`;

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
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  const months = new Map<string, Meeting[]>();
  for (const meeting of preview.meetings) {
    const key = meeting.date.slice(0, 7);
    const meetings = months.get(key);
    if (meetings) meetings.push(meeting);
    else months.set(key, [meeting]);
  }
  const firstInPeriod = new Map(
    preview.meetings
      .filter((meeting, index) => meeting.period !== preview.meetings[index - 1]?.period)
      .map((meeting) => [meeting.date, meeting]),
  );
  const scheduled = preview.meetings.filter((meeting) => meeting.alreadyScheduled).length;
  const pendingCount = preview.meetings.length - scheduled;

  return (
    <section className="space-y-5" aria-labelledby="review-meetings">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border bg-card p-4 sm:p-5">
        <div className="min-w-0 space-y-1">
          <h2 ref={heading} tabIndex={-1} id="review-meetings" className="text-xl font-semibold">
            Review meeting dates
          </h2>
          <p className="break-words font-medium">{preview.name}</p>
          <p className="break-words text-sm text-muted-foreground">
            {preview.location} · Eastern time
          </p>
        </div>
        <div className="text-sm tabular-nums">
          <p className="font-semibold">{countLabel(pendingCount)} to publish</p>
          {scheduled > 0 && (
            <p className="text-muted-foreground">{scheduled} already on the calendar</p>
          )}
        </div>
      </div>
      {preview.breaks.length > 0 && (
        <section
          aria-labelledby="break-preview"
          className="space-y-3 rounded-xl border bg-muted/40 p-4 sm:p-5"
        >
          <h3 id="break-preview" className="flex items-center gap-2 font-semibold">
            <Coffee className="size-4" aria-hidden="true" /> Breaks in this schedule
          </h3>
          <ul className="space-y-2 text-sm">
            {preview.breaks.map((item) => (
              <li
                key={JSON.stringify(item)}
                className="flex flex-wrap justify-between gap-x-4 gap-y-1"
              >
                <span className="min-w-0 break-words font-medium">{item.name}</span>
                <span className="text-muted-foreground">
                  {breakDate.formatRange(new Date(item.startsOn), new Date(item.endsOn))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="space-y-5">
        {Array.from(months, ([key, meetings]) => (
          <section
            key={key}
            aria-labelledby={`month-${key}`}
            className="overflow-hidden rounded-xl border bg-card"
          >
            <h3 id={`month-${key}`} className="border-b px-4 py-3 font-semibold sm:px-5">
              {month.format(new Date(`${key}-01`))}
            </h3>
            <ol className="divide-y">
              {meetings.map((meeting) => (
                <li key={meeting.startsAt} className="px-4 py-2.5 sm:px-5">
                  {firstInPeriod.get(meeting.date) === meeting && (
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">
                      First meeting of schedule period {meeting.period}
                    </p>
                  )}
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
                    <time className="font-medium" dateTime={meeting.date}>
                      {day.format(new Date(meeting.date))}
                    </time>
                    <span className="tabular-nums text-muted-foreground">
                      {clock.format(new Date(meeting.startsAt))} –{' '}
                      {clock.format(new Date(meeting.endsAt))}
                      {meeting.alreadyScheduled && (
                        <span className="ml-2 text-xs">On calendar</span>
                      )}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <div className="space-y-3 border-t pt-5">
        {feedback}
        <div className="flex flex-wrap gap-2">
          {pendingCount > 0 && (
            <Button type="button" className={buttonStyle} disabled={pending} onClick={onPublish}>
              <CalendarDays aria-hidden="true" />
              {pending ? 'Publishing…' : `Publish ${countLabel(pendingCount)}`}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className={buttonStyle}
            disabled={pending}
            onClick={onEdit}
          >
            Edit schedule
          </Button>
          {pendingCount === 0 && (
            <Button asChild className={buttonStyle}>
              <Link href="/events">View calendar</Link>
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

export function SchedulePublished({
  published,
  alreadyScheduled,
}: {
  published: number;
  alreadyScheduled: number;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section
      aria-labelledby="published-meetings"
      className="space-y-3 rounded-xl border bg-card p-5 sm:p-6"
    >
      <h2
        ref={heading}
        tabIndex={-1}
        id="published-meetings"
        className="flex items-center gap-2 text-xl font-semibold"
      >
        <Check className="size-5" aria-hidden="true" />
        {published ? `${countLabel(published)} published` : 'Meetings already scheduled'}
      </h2>
      {alreadyScheduled > 0 && (
        <p className="text-sm text-muted-foreground">
          {countLabel(alreadyScheduled)} already on the calendar.
        </p>
      )}
      <Button asChild className={buttonStyle}>
        <Link href="/events">View calendar</Link>
      </Button>
    </section>
  );
}

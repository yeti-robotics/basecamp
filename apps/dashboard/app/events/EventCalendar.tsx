'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { TeamEvent } from '@/lib/events';
import { generateCalendarDays, getEventsForDay, getTeamDateKey } from './calendar-utils';

// Data received from the parent component.
interface EventCalendarProps {
  events: TeamEvent[];
  now: string;
  initialDate?: string;
  monthHidden?: boolean;
  viewSwitch?: ReactNode;
}

// Allow filtering by a specific event type or all events.
type EventFilter = TeamEvent['eventType'] | 'all';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const eventLabels: Record<TeamEvent['eventType'], string> = {
  meeting: 'Meeting',
  extra_meeting: 'Extra meeting',
  outreach: 'Outreach',
  other: 'Other',
};

const hourLabels: Record<TeamEvent['hourCategory'], string> = {
  meeting: 'Meeting hours',
  outreach: 'Outreach hours',
  none: 'No hours',
};

// Each event type receives a different visual style.
const eventColors: Record<TeamEvent['eventType'], string> = {
  meeting: 'bg-yeti-blue/15 text-yeti-blue',
  extra_meeting: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  outreach: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  other: 'bg-muted text-muted-foreground',
};

// Solid versions of the event colors, used for the compact phone markers.
const eventDotColors: Record<TeamEvent['eventType'], string> = {
  meeting: 'bg-yeti-blue',
  extra_meeting: 'bg-purple-500',
  outreach: 'bg-emerald-500',
  other: 'bg-muted-foreground',
};

// Include the date and time so overnight events are displayed correctly.
const dateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/New_York',
});

const monthFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const dayFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

export function EventCalendar({
  events,
  now,
  initialDate,
  monthHidden = false,
  viewSwitch,
}: EventCalendarProps) {
  // Determine today's date using the team's timezone.
  const today = getTeamDateKey(now);
  const todayYear = Number(today.slice(0, 4));
  const todayMonth = Number(today.slice(5, 7)) - 1;
  const todayDay = Number(today.slice(8, 10));

  const startingDate = initialDate ?? today;
  const [currentMonth, setCurrentMonth] = useState({
    year: Number(startingDate.slice(0, 4)),
    month: Number(startingDate.slice(5, 7)) - 1,
  });

  // Store the selected date and active filters.
  const [selectedDay, setSelectedDay] = useState(Number(startingDate.slice(8, 10)));
  const [eventFilter, setEventFilter] = useState<EventFilter>('all');
  const [seasonFilter, setSeasonFilter] = useState('all');

  const { year, month } = currentMonth;

  // Generate calendar cells for the current month.
  const calendarDays = generateCalendarDays(year, month);

  // Map each unique season ID to its display name.
  // Using a Map prevents duplicate seasons in the dropdown.
  const seasonOptions = Array.from(
    new Map(events.map((event) => [event.seasonId, event.seasonName])),
  );

  // An event must match both the type and season filters.
  const filteredEvents = events.filter((event) => {
    const matchesType = eventFilter === 'all' || event.eventType === eventFilter;

    const matchesSeason = seasonFilter === 'all' || String(event.seasonId) === seasonFilter;

    return matchesType && matchesSeason;
  });

  // Retrieve matching events for the selected calendar date.
  const selectedEvents = getEventsForDay(filteredEvents, year, month, selectedDay);

  const monthLabel = monthFormatter.format(new Date(Date.UTC(year, month, 1)));

  // Navigate between months, including transitions between years.
  function changeMonth(direction: number) {
    setCurrentMonth((previous) => {
      const nextDate = new Date(Date.UTC(previous.year, previous.month + direction, 1));

      return {
        year: nextDate.getUTCFullYear(),
        month: nextDate.getUTCMonth(),
      };
    });

    // Reset selection because the new month may have fewer days.
    setSelectedDay(1);
  }

  // Return to today's month and select today's date.
  function goToToday() {
    setCurrentMonth({
      year: todayYear,
      month: todayMonth,
    });

    setSelectedDay(todayDay);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <div className="mr-auto" hidden={monthHidden}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold sm:text-lg" aria-live="polite">
              {monthLabel}
            </h2>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="pointer-coarse:size-11"
                aria-label="Previous month"
                onClick={() => changeMonth(-1)}
              >
                <ChevronLeft aria-hidden="true" />
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon"
                className="pointer-coarse:size-11"
                aria-label="Next month"
                onClick={() => changeMonth(1)}
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
            <Button type="button" variant="outline" onClick={goToToday}>
              Today
            </Button>
          </div>
        </div>

        <div hidden={monthHidden} className="min-w-0 max-sm:mr-auto">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={eventFilter}
              onValueChange={(value) => setEventFilter(value as EventFilter)}
            >
              <SelectTrigger aria-label="Filter event type" className="w-auto">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All events</SelectItem>
                {Object.entries(eventLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={seasonFilter} onValueChange={setSeasonFilter}>
              <SelectTrigger
                aria-label="Filter season"
                className="w-auto min-w-0 max-w-44 [&>span]:truncate"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All seasons</SelectItem>
                {seasonOptions.map(([id, name]) => (
                  <SelectItem key={id} value={String(id)}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {viewSwitch}
      </div>

      <section aria-label="Team calendar" className="space-y-3" hidden={monthHidden}>
        {/* All seven days fit on phones; cells show compact markers until there is room for names. */}
        <div className="@container overflow-hidden rounded-lg border bg-card">
          <div>
            {/* Seven columns, one for each weekday. */}
            <div className="grid grid-cols-7 border-b bg-muted/40">
              {weekdays.map((weekday) => (
                <div
                  key={weekday}
                  className="px-1 py-2 text-center text-xs font-medium text-muted-foreground @min-[36rem]:px-2 @min-[36rem]:text-left"
                >
                  {weekday}
                </div>
              ))}
            </div>

            {/* Render every generated calendar cell. */}
            <div className="grid grid-cols-7">
              {calendarDays.map((day, index) => {
                // Empty cells fill space outside the current month.
                if (day === null) {
                  return (
                    <div
                      // biome-ignore lint/suspicious/noArrayIndexKey: Stateless calendar placeholder.
                      key={`empty-${index}`}
                      className="h-14 border-r border-b bg-muted/20 nth-[7n]:border-r-0 nth-last-[-n+7]:border-b-0 @min-[36rem]:h-24"
                    />
                  );
                }

                // Find events matching this date and the active filters.
                const dayEvents = getEventsForDay(filteredEvents, year, month, day);

                const isSelected = selectedDay === day;

                const isToday = year === todayYear && month === todayMonth && day === todayDay;

                return (
                  <button
                    key={`day-${day}`}
                    type="button"
                    aria-label={`${monthLabel} day ${day}`}
                    aria-description={
                      dayEvents.length > 0
                        ? `${dayEvents.length} ${dayEvents.length === 1 ? 'event' : 'events'}`
                        : undefined
                    }
                    aria-pressed={isSelected}
                    aria-current={isToday ? 'date' : undefined}
                    onClick={() => setSelectedDay(day)}
                    className={`flex h-14 min-w-0 flex-col items-start border-r border-b p-1 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring nth-[7n]:border-r-0 nth-last-[-n+7]:border-b-0 @min-[36rem]:h-24 @min-[36rem]:p-1.5 ${
                      isSelected ? 'bg-yeti-blue/10' : 'hover:bg-muted/50'
                    }`}
                  >
                    <span
                      className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs tabular-nums ${
                        isToday ? 'bg-primary text-primary-foreground' : ''
                      }`}
                    >
                      {day}
                    </span>

                    {/* Phones: one marker per event, up to three. */}
                    {dayEvents.length > 0 && (
                      <span
                        aria-hidden="true"
                        className="mt-1 flex items-center gap-0.5 px-0.5 @min-[36rem]:hidden"
                      >
                        {dayEvents.slice(0, 3).map((event) => (
                          <span
                            key={event.id}
                            className={`size-1.5 shrink-0 rounded-full ${
                              event.status === 'cancelled'
                                ? 'bg-muted-foreground/40'
                                : eventDotColors[event.eventType]
                            }`}
                          />
                        ))}
                      </span>
                    )}
                    {dayEvents.length > 3 && (
                      <span
                        aria-hidden="true"
                        className="px-0.5 text-[0.625rem] leading-3 text-muted-foreground @min-[36rem]:hidden"
                      >
                        +{dayEvents.length - 3}
                      </span>
                    )}

                    {/* Larger screens: display up to two events inside each cell. */}
                    <span className="mt-1 hidden w-full space-y-0.5 @min-[36rem]:block">
                      {dayEvents.slice(0, 2).map((event) => (
                        <span
                          key={event.id}
                          className={`block truncate rounded px-1 py-0.5 text-xs leading-3.5 ${
                            event.status === 'cancelled'
                              ? 'bg-muted text-muted-foreground line-through'
                              : eventColors[event.eventType]
                          }`}
                        >
                          {event.name}
                        </span>
                      ))}

                      {/* Indicate when additional events are available. */}
                      {dayEvents.length > 2 && (
                        <span className="block text-xs text-muted-foreground">
                          +{dayEvents.length - 2} more
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Legend explaining the calendar event colors. */}
        <div className="flex flex-wrap items-center gap-2">
          {Object.entries(eventLabels).map(([value, label]) => (
            <span
              key={value}
              className={`rounded px-2 py-1 text-xs ${eventColors[value as TeamEvent['eventType']]}`}
            >
              {label}
            </span>
          ))}

          <span className="rounded bg-muted px-2 py-1 text-xs text-muted-foreground line-through">
            Cancelled
          </span>
        </div>

        {/* Detailed events for the currently selected date. */}
        <div className="space-y-3 rounded-lg border bg-card p-4">
          <h3 className="font-semibold">
            {dayFormatter.format(new Date(Date.UTC(year, month, selectedDay)))}
          </h3>

          {selectedEvents.length === 0 ? (
            <p className="text-sm text-muted-foreground">No events scheduled for this date.</p>
          ) : (
            selectedEvents.map((event) => (
              <article key={event.id} className="space-y-2 rounded-lg border p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-medium">{event.name}</h4>

                  <Badge variant="outline">{eventLabels[event.eventType]}</Badge>

                  {event.status === 'cancelled' && <Badge variant="destructive">Cancelled</Badge>}
                </div>

                {/* Display complete timestamps for multi-day events. */}
                <p className="text-sm text-muted-foreground">
                  <time dateTime={event.startsAt}>
                    {dateTimeFormatter.format(new Date(event.startsAt))}
                  </time>
                  {' – '}
                  <time dateTime={event.endsAt}>
                    {dateTimeFormatter.format(new Date(event.endsAt))}
                  </time>
                  {' ET'}
                </p>

                <p className="text-sm">{event.location}</p>

                {event.description && (
                  <p className="text-sm text-muted-foreground">{event.description}</p>
                )}

                {/* Cancelled events have no scheduled hour contribution. */}
                <p className="text-xs text-muted-foreground">
                  {event.seasonName}
                  {' · '}
                  {event.status === 'cancelled'
                    ? 'No attendance hours'
                    : hourLabels[event.hourCategory]}
                </p>
              </article>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

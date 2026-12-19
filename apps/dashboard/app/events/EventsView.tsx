'use client';

import { CalendarDays, List } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { TeamEvent } from '@/lib/events';
import type { Season } from '@/lib/seasons';
import { EventsList } from '../EventsList';
import { EventCalendar } from './EventCalendar';

interface EventsViewProps {
  events: TeamEvent[];
  now: string;
  initialDate?: string;
  canManage: boolean;
  seasons: Season[];
}

const views = [
  ['month', CalendarDays, 'Month'],
  ['list', List, 'List'],
] as const;

const viewButtonClassName =
  'rounded-md px-2.5 text-muted-foreground aria-pressed:border-border aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs dark:aria-pressed:bg-background';

export function EventsView({ events, now, initialDate, canManage, seasons }: EventsViewProps) {
  const [view, setView] = useState<(typeof views)[number][0]>('month');

  const viewSwitch = (
    <fieldset className="inline-flex shrink-0 gap-0.5 rounded-lg border bg-muted/60 p-0.5">
      <legend className="sr-only">Event view</legend>
      {views.map(([mode, Icon, label]) => (
        <Button
          key={mode}
          type="button"
          variant="ghost"
          size="sm"
          className={viewButtonClassName}
          aria-pressed={view === mode}
          onClick={() => setView(mode)}
        >
          <Icon aria-hidden="true" />
          {label}
        </Button>
      ))}
    </fieldset>
  );

  return (
    <div className="space-y-6">
      <EventsList
        events={events}
        now={now}
        canManage={canManage}
        seasons={seasons}
        listHidden={view !== 'list'}
        heading={<h1 className="text-3xl font-semibold tracking-tight">Calendar</h1>}
      >
        <EventCalendar
          events={events}
          now={now}
          initialDate={initialDate}
          monthHidden={view !== 'month'}
          viewSwitch={viewSwitch}
        />
      </EventsList>
    </div>
  );
}

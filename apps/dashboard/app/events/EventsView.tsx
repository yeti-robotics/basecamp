'use client';

import { CalendarDays, List } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { TeamEvent } from '@/lib/events';
import type { Season } from '@/lib/seasons';
import { EventsList } from '../EventsList';
import { EventCalendar } from './EventCalendar';

// Information passed down from the server component.
interface EventsViewProps {
  events: TeamEvent[];
  now: string;
  initialDate?: string;
  canManage: boolean;
  seasons: Season[];
}

// Restrict the available views to these two values.
type ViewMode = 'month' | 'list';

const viewButtonClassName =
  'rounded-md px-2.5 text-muted-foreground aria-pressed:border-border aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs dark:aria-pressed:bg-background';

export function EventsView({ events, now, initialDate, canManage, seasons }: EventsViewProps) {
  const [view, setView] = useState<ViewMode>('month');

  const viewSwitch = (
    <fieldset className="inline-flex shrink-0 gap-0.5 rounded-lg border bg-muted/60 p-0.5">
      <legend className="sr-only">Event view</legend>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={viewButtonClassName}
        aria-pressed={view === 'month'}
        onClick={() => setView('month')}
      >
        <CalendarDays aria-hidden="true" />
        Month
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={viewButtonClassName}
        aria-pressed={view === 'list'}
        onClick={() => setView('list')}
      >
        <List aria-hidden="true" />
        List
      </Button>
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

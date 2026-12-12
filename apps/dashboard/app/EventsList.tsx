'use client';

import { useForm, useStore } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronDown, MapPin, Pencil, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DropdownMenu } from 'radix-ui';
import { type ReactNode, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DateTimePicker, isCompleteLocalDateTime } from '@/components/ui/date-time-picker';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toLocalDateTimeInput } from '@/lib/dates';
import type { TeamEvent } from '@/lib/events';
import { type OutreachView, outreachRequest } from '@/lib/outreach';
import { useViewerKey } from '@/lib/queries';
import type { Season } from '@/lib/seasons';
import { stringField, submitForm } from '@/lib/submit-form';
import { useServerMutation } from '@/lib/use-server-mutation';
import { OpportunityForm } from './outreach/OpportunityForm';

type EventForm = {
  seasonId: string;
  name: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  eventType: TeamEvent['eventType'];
  hourCategory: TeamEvent['hourCategory'];
};

const emptyForm = (seasonId: string): EventForm => ({
  seasonId,
  name: '',
  description: '',
  location: '',
  startsAt: '',
  endsAt: '',
  eventType: 'meeting',
  hourCategory: 'meeting',
});

const eventTypeLabels: Record<TeamEvent['eventType'], string> = {
  meeting: 'Meeting',
  extra_meeting: 'Extra meeting',
  outreach: 'Outreach',
  other: 'Other',
};

const hourCategoryLabels: Record<TeamEvent['hourCategory'], string> = {
  meeting: 'Meeting hours',
  outreach: 'Outreach hours',
  none: 'No hours',
};

const eventDate = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'America/New_York',
});
const eventTime = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/New_York',
});

function EventCard({
  event,
  canManage,
  isPast,
  pending,
  onEdit,
  onCancel,
}: {
  event: TeamEvent;
  canManage: boolean;
  isPast: boolean;
  pending: boolean;
  onEdit: () => void;
  onCancel: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const cancelTrigger = useRef<HTMLButtonElement>(null);
  const startsAt = new Date(event.startsAt);
  const endsAt = new Date(event.endsAt);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>{event.name}</CardTitle>
            <CardDescription className="mt-1">{event.seasonName}</CardDescription>
          </div>
          <div className="flex gap-2">
            <Badge variant="outline">{eventTypeLabels[event.eventType]}</Badge>
            {event.status === 'cancelled' && <Badge variant="destructive">Cancelled</Badge>}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="space-y-2">
          <p>
            <time dateTime={event.startsAt}>
              {eventDate.format(startsAt)} · {eventTime.format(startsAt)}
            </time>
            {' – '}
            <time dateTime={event.endsAt}>{eventTime.format(endsAt)}</time>
          </p>
          <p className="text-muted-foreground">{event.location}</p>
          {event.description && <p className="text-muted-foreground">{event.description}</p>}
          <p className="text-xs text-muted-foreground">{hourCategoryLabels[event.hourCategory]}</p>
        </div>
        {event.managedOutreach && (
          <Link href="/outreach" className="text-sm font-medium text-primary underline">
            View in Outreach
          </Link>
        )}
        {canManage && !event.managedOutreach && (
          <div className="flex flex-wrap gap-2 border-t pt-3">
            <Button variant="outline" size="sm" disabled={pending} onClick={onEdit}>
              <Pencil aria-hidden="true" /> Edit
            </Button>
            {event.status !== 'cancelled' && !isPast && (
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                ref={cancelTrigger}
                onClick={() => setConfirming(true)}
              >
                <X aria-hidden="true" /> Cancel event
              </Button>
            )}
          </div>
        )}
        {confirming && (
          <ConfirmDialog
            title={`Cancel “${event.name}”?`}
            description="It will remain visible as cancelled."
            confirmLabel="Cancel event"
            returnFocusRef={cancelTrigger}
            onClose={() => setConfirming(false)}
            onConfirm={onCancel}
          />
        )}
      </CardContent>
    </Card>
  );
}

export function EventsList({
  events,
  canManage,
  seasons,
  now,
  listHidden = false,
  heading,
  children,
}: {
  events: TeamEvent[];
  canManage: boolean;
  seasons: Season[];
  now: string;
  listHidden?: boolean;
  heading?: ReactNode;
  children?: ReactNode;
}) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const save = useServerMutation({
    mutationFn: persistEvent,
    onSuccess: () => {
      closeForm();
      router.refresh();
    },
    onError: (error) => setError(error.message),
  });
  const cancel = useServerMutation({
    mutationFn: cancelScheduledEvent,
    onSuccess: () => router.refresh(),
    onError: (error) => setError(error.message),
  });
  const pending = save.isPending || cancel.isPending;
  const [error, setError] = useState('');
  const form = useForm({
    defaultValues: emptyForm(''),
    onSubmit: ({ value }) => {
      if (pending) return;
      if (!isCompleteLocalDateTime(value.startsAt) || !isCompleteLocalDateTime(value.endsAt)) {
        setError('Choose a start and end date and time.');
        return;
      }
      save.mutate(value);
    },
  });
  const eventType = useStore(form.store, (state) => state.values.eventType);
  const creatingOutreach = editingId === null && eventType === 'outreach';
  const currentTime = new Date(now).getTime();
  const upcoming = events
    .filter(
      (event) => event.status === 'scheduled' && new Date(event.startsAt).getTime() >= currentTime,
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const previous = events
    .filter(
      (event) => event.status === 'cancelled' || new Date(event.startsAt).getTime() < currentTime,
    )
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  function startCreate() {
    const currentSeasonId =
      seasons.find((season) => season.period === 'current')?.id ?? seasons[0]?.id;
    setEditingId(null);
    form.reset(emptyForm(String(currentSeasonId ?? '')), { keepDefaultValues: true });
    setError('');
    setShowForm(true);
  }

  function startEdit(event: TeamEvent) {
    setEditingId(event.id);
    form.reset(
      {
        seasonId: String(event.seasonId),
        name: event.name,
        description: event.description ?? '',
        location: event.location,
        startsAt: toLocalDateTimeInput(event.startsAt),
        endsAt: toLocalDateTimeInput(event.endsAt),
        eventType: event.eventType,
        hourCategory: event.hourCategory,
      },
      { keepDefaultValues: true },
    );
    setError('');
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditingId(null);
    setError('');
  }

  async function persistEvent(draft: EventForm) {
    setError('');
    const response = await fetch(editingId === null ? '/api/events' : `/api/events/${editingId}`, {
      method: editingId === null ? 'POST' : 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...draft,
        seasonId: Number(draft.seasonId),
        description: draft.description.trim() || null,
        startsAt: new Date(draft.startsAt).toISOString(),
        endsAt: new Date(draft.endsAt).toISOString(),
      }),
    }).catch(() => {
      throw new Error('The event could not be saved. Check your connection and try again.');
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(
        typeof result?.message === 'string' ? result.message : 'The event could not be saved.',
      );
    }
  }

  function cancelEvent(event: TeamEvent) {
    if (!pending) cancel.mutate(event);
  }

  async function cancelScheduledEvent(event: TeamEvent) {
    setError('');
    const response = await fetch(`/api/events/${event.id}/cancel`, { method: 'POST' }).catch(() => {
      throw new Error('The event could not be cancelled. Check your connection and try again.');
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(
        typeof result?.message === 'string' ? result.message : 'The event could not be cancelled.',
      );
    }
  }

  function renderEvents(items: TeamEvent[]) {
    return items.map((event) => (
      <EventCard
        key={event.id}
        event={event}
        canManage={canManage}
        isPast={new Date(event.startsAt).getTime() < currentTime}
        pending={pending}
        onEdit={() => startEdit(event)}
        onCancel={() => void cancelEvent(event)}
      />
    ));
  }

  return (
    <>
      {(heading || canManage) && (
        <header className="flex flex-wrap items-center justify-between gap-4">
          {heading}
          {canManage && (
            <div className="ml-auto inline-flex">
              <Button
                type="button"
                size="lg"
                className={
                  seasons.length > 0
                    ? 'min-h-11 rounded-r-none motion-reduce:transition-none'
                    : 'min-h-11 motion-reduce:transition-none'
                }
                onClick={startCreate}
                disabled={pending || seasons.length === 0}
              >
                <Plus aria-hidden="true" /> Add event
              </Button>
              {seasons.length > 0 && (
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <Button
                      type="button"
                      size="icon-lg"
                      className="size-11 rounded-l-none border-l-primary-foreground/30 motion-reduce:transition-none"
                      aria-label="More event actions"
                      disabled={pending || showForm}
                    >
                      <ChevronDown aria-hidden="true" />
                    </Button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      align="end"
                      sideOffset={4}
                      className="z-50 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-lg"
                    >
                      <DropdownMenu.Item asChild>
                        <Link
                          href="/events/schedule"
                          className="flex items-center gap-2 rounded-md px-2 py-2 outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                        >
                          <CalendarDays aria-hidden="true" className="size-4" />
                          Schedule recurring meetings
                        </Link>
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              )}
            </div>
          )}
        </header>
      )}
      {canManage && (showForm || seasons.length === 0) && (
        <section className="max-w-3xl space-y-4" aria-label="Event management">
          {seasons.length === 0 && (
            <Alert>
              <AlertDescription>Create a season before scheduling an event.</AlertDescription>
            </Alert>
          )}
          {showForm && creatingOutreach && (
            <CalendarOpportunity draft={form.state.values} onClose={closeForm} />
          )}
          {showForm && !creatingOutreach && (
            <Card>
              <CardHeader>
                <CardTitle>{editingId === null ? 'Add an event' : 'Edit event'}</CardTitle>
                <CardDescription>
                  Times are entered in your local time and displayed in Eastern time.
                </CardDescription>
              </CardHeader>
              <CardContent className="border-t pt-5">
                <form className="grid gap-4 sm:grid-cols-2" onSubmit={submitForm(form)}>
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor="event-name">Name</Label>
                    <form.Field name="name">
                      {(field) => <Input id="event-name" required {...stringField(field)} />}
                    </form.Field>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="event-season">Season</Label>
                    <form.Field name="seasonId">
                      {(field) => (
                        <Select
                          value={field.state.value}
                          required
                          onValueChange={field.handleChange}
                        >
                          <SelectTrigger id="event-season">
                            <SelectValue placeholder="Select a season" />
                          </SelectTrigger>
                          <SelectContent>
                            {seasons.map((season) => (
                              <SelectItem key={season.id} value={String(season.id)}>
                                {season.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </form.Field>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="event-type">Type</Label>
                    <form.Field name="eventType">
                      {(field) => (
                        <Select
                          value={field.state.value}
                          onValueChange={(value) =>
                            field.handleChange(value as TeamEvent['eventType'])
                          }
                        >
                          <SelectTrigger id="event-type">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries(eventTypeLabels).map(([value, label]) => (
                              <SelectItem key={value} value={value}>
                                {label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </form.Field>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="event-hour-category">Hour contribution</Label>
                    <form.Field name="hourCategory">
                      {(field) => (
                        <Select
                          value={field.state.value}
                          onValueChange={(value) =>
                            field.handleChange(value as TeamEvent['hourCategory'])
                          }
                        >
                          <SelectTrigger id="event-hour-category">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries(hourCategoryLabels).map(([value, label]) => (
                              <SelectItem key={value} value={value}>
                                {label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </form.Field>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="event-location">Location</Label>
                    <InputGroup>
                      <InputGroupAddon aria-hidden="true">
                        <MapPin />
                      </InputGroupAddon>
                      <form.Field name="location">
                        {(field) => (
                          <InputGroupInput id="event-location" required {...stringField(field)} />
                        )}
                      </form.Field>
                    </InputGroup>
                  </div>
                  <div className="space-y-2">
                    <form.Field name="startsAt">
                      {(field) => (
                        <DateTimePicker
                          id="event-starts-at"
                          label="Start"
                          required={true}
                          value={field.state.value}
                          onValueChange={field.handleChange}
                        />
                      )}
                    </form.Field>
                  </div>
                  <div className="space-y-2">
                    <form.Field name="endsAt">
                      {(field) => (
                        <DateTimePicker
                          id="event-ends-at"
                          label="End"
                          required={true}
                          value={field.state.value}
                          onValueChange={field.handleChange}
                        />
                      )}
                    </form.Field>
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor="event-description">Description (optional)</Label>
                    <form.Field name="description">
                      {(field) => (
                        <textarea
                          id="event-description"
                          {...stringField(field)}
                          className="min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                        />
                      )}
                    </form.Field>
                  </div>
                  {error && (
                    <Alert variant="destructive" className="sm:col-span-2">
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  )}
                  <div className="flex gap-2 sm:col-span-2">
                    <Button type="submit" disabled={pending || seasons.length === 0}>
                      {pending ? 'Saving…' : editingId === null ? 'Create event' : 'Save event'}
                    </Button>
                    <Button type="button" variant="outline" disabled={pending} onClick={closeForm}>
                      Cancel
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}
        </section>
      )}
      {error && !showForm && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {children}
      <div className="max-w-3xl space-y-8" hidden={listHidden}>
        {events.length === 0 ? (
          <Empty className="min-h-64">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CalendarDays aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>No events scheduled</EmptyTitle>
              <EmptyDescription>Team events will appear here when they are added.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            {upcoming.length > 0 && (
              <section aria-labelledby="upcoming-events-heading" className="space-y-3">
                <h2 id="upcoming-events-heading" className="text-lg font-medium">
                  Upcoming events
                </h2>
                {renderEvents(upcoming)}
              </section>
            )}
            {previous.length > 0 && (
              <section aria-labelledby="previous-events-heading" className="space-y-3">
                <h2 id="previous-events-heading" className="text-lg font-medium">
                  Past and cancelled events
                </h2>
                {renderEvents(previous)}
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}

function CalendarOpportunity({ draft, onClose }: { draft: EventForm; onClose: () => void }) {
  const router = useRouter();
  const viewer = useViewerKey();
  const { data: supervisors, error } = useQuery({
    queryKey: [...viewer, 'outreach', 'calendar-supervisors'],
    queryFn: async ({ signal }) => {
      const view = await outreachRequest<OutreachView>('', { signal }).catch(() => {
        throw new Error('Could not load outreach. Please try again.');
      });
      if (!view.canManage) throw new Error('You cannot manage outreach opportunities.');
      if (view.seasonId === null) throw new Error('A current season is required for outreach.');
      return view.supervisors;
    },
    retry: false,
    gcTime: 0,
  });

  if (!supervisors || error)
    return (
      <div className="space-y-2">
        <p role={error ? 'alert' : 'status'}>{error?.message ?? 'Loading outreach…'}</p>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </div>
    );

  return (
    <OpportunityForm
      opportunity={null}
      defaults={draft}
      supervisors={supervisors}
      onClose={onClose}
      onSaved={() => {
        onClose();
        router.refresh();
      }}
    />
  );
}

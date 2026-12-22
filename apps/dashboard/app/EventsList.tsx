'use client';

import type { EventInput } from '@repo/contracts/events';
import { useForm, useStore } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronDown, MapPin, Pencil, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DropdownMenu } from 'radix-ui';
import { type ReactNode, useMemo, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DateTimePicker } from '@/components/ui/date-time-picker';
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
import { teamTimeToIso, toLocalDateTimeInput } from '@/lib/dates';
import type { TeamEvent } from '@/lib/events';
import { isCompleteLocalDateTime } from '@/lib/local-date-time';
import { type OutreachView, outreachRequest } from '@/lib/outreach';
import { useViewerKey } from '@/lib/queries';
import type { Season } from '@/lib/seasons';
import { stringField, submitForm } from '@/lib/submit-form';
import { dateFormatterByZone } from '@/lib/team-time-zone';
import { useServerMutation } from '@/lib/use-server-mutation';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';
import { eventLabels, hourLabels } from './events/calendar-utils';
import { EventTimeZone } from './events/EventTimeZone';
import { OpportunityForm } from './outreach/OpportunityForm';

const eventDateByZone = dateFormatterByZone('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const eventTimeByZone = dateFormatterByZone('en-US', {
  hour: 'numeric',
  minute: '2-digit',
});

type EventForm = Omit<EventInput, 'seasonId' | 'description'> & {
  timeZone: string;
  seasonId: string;
  description: string;
};

const emptyForm = (teamZone: string, seasonId: string): EventForm => ({
  seasonId,
  name: '',
  description: '',
  location: '',
  timeZone: teamZone,
  startsAt: '',
  endsAt: '',
  eventType: 'meeting',
  hourCategory: 'meeting',
});

async function writeEvent(
  path: string,
  request: RequestInit,
  action: 'saved' | 'cancelled' | 'removed',
) {
  const message = `The event could not be ${action}.`;
  const response = await fetch(path, request).catch(() => {
    throw new Error(`${message} Check your connection and try again.`);
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(typeof result?.message === 'string' ? result.message : message);
  }
}

function EventSelect<T extends string>({
  id,
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: [string, string][];
  placeholder?: string;
  onChange: (value: T) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} required onValueChange={(key) => onChange(key as T)}>
        <SelectTrigger id={id}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map(([key, name]) => (
            <SelectItem key={key} value={key}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function EventCard({
  event,
  canManage,
  upcoming,
  pending,
  onEdit,
  onCancel,
  onRemove,
  removalError,
}: {
  event: TeamEvent;
  canManage: boolean;
  upcoming: boolean;
  pending: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onRemove: () => void;
  removalError?: string;
}) {
  const { teamZone, zoneLabel } = useTeamTimeZone();
  const [confirming, setConfirming] = useState<'cancel' | 'remove' | null>(null);
  const removeTrigger = useRef<HTMLButtonElement>(null);
  const cancelTrigger = useRef<HTMLButtonElement>(null);
  const timeZone = event.timeZone ?? teamZone;
  const eventDate = eventDateByZone(timeZone);
  const eventTime = eventTimeByZone(timeZone);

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
            <Badge variant="outline">{eventLabels[event.eventType]}</Badge>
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
            <time dateTime={event.endsAt}>
              {eventDate.format(startsAt) !== eventDate.format(endsAt) &&
                `${eventDate.format(endsAt)} · `}
              {eventTime.format(endsAt)}
            </time>{' '}
            {event.timeZone ?? zoneLabel}
          </p>
          <p className="text-muted-foreground">{event.location}</p>
          {event.description && <p className="text-muted-foreground">{event.description}</p>}
          <p className="text-xs text-muted-foreground">{hourLabels[event.hourCategory]}</p>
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
            {upcoming && (
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                ref={cancelTrigger}
                onClick={() => setConfirming('cancel')}
              >
                <X aria-hidden="true" /> Cancel event
              </Button>
            )}
            {(event.eventType === 'meeting' || event.eventType === 'extra_meeting') &&
              event.status === 'scheduled' && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto text-muted-foreground"
                  disabled={pending}
                  ref={removeTrigger}
                  onClick={() => setConfirming('remove')}
                >
                  Added by mistake?
                </Button>
              )}
          </div>
        )}
        {removalError && (
          <Alert variant="destructive">
            <AlertDescription>{removalError}</AlertDescription>
          </Alert>
        )}
        {confirming === 'remove' && (
          <ConfirmDialog
            title={`Remove “${event.name}”?`}
            description={`${eventDate.format(startsAt)} · ${eventTime.format(startsAt)} ${event.timeZone ?? zoneLabel}. ${upcoming ? 'If plans changed, use Cancel event to keep the meeting visible as cancelled. ' : ''}Only remove this date if it was added by mistake. Removal is permanent.`}
            confirmLabel="Remove meeting"
            returnFocusRef={removeTrigger}
            onClose={() => setConfirming(null)}
            onConfirm={onRemove}
          />
        )}
        {confirming === 'cancel' && (
          <ConfirmDialog
            title={`Cancel “${event.name}”?`}
            description="It will remain visible as cancelled."
            confirmLabel="Cancel event"
            returnFocusRef={cancelTrigger}
            onClose={() => setConfirming(null)}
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
  const { teamZone } = useTeamTimeZone();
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
  const remove = useServerMutation({
    mutationFn: (id: number) => writeEvent(`/api/events/${id}`, { method: 'DELETE' }, 'removed'),
    onSuccess: (_, id) => {
      if (editingId === id) closeForm();
      router.refresh();
    },
  });
  const pending = save.isPending || cancel.isPending || remove.isPending;
  const [error, setError] = useState('');
  const form = useEventForm({ pending, onSave: save.mutate, onError: setError });
  const eventType = useStore(form.store, (state) => state.values.eventType);
  const creatingOutreach = editingId === null && eventType === 'outreach';

  function startCreate() {
    const currentSeasonId =
      seasons.find((season) => season.period === 'current')?.id ?? seasons[0]?.id;
    setEditingId(null);
    form.reset(emptyForm(teamZone, String(currentSeasonId ?? '')), { keepDefaultValues: true });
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
        timeZone: event.timeZone ?? teamZone,
        startsAt: toLocalDateTimeInput(event.startsAt, 16, event.timeZone ?? teamZone),
        endsAt: toLocalDateTimeInput(event.endsAt, 16, event.timeZone ?? teamZone),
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
    const original = events.find((event) => event.id === editingId);
    await writeEvent(
      editingId === null ? '/api/events' : `/api/events/${editingId}`,
      {
        method: editingId === null ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...draft,
          timeZone: draft.timeZone === teamZone ? null : draft.timeZone,
          seasonId: Number(draft.seasonId),
          description: draft.description.trim() || null,
          startsAt: teamTimeToIso(draft.startsAt, draft.timeZone, original?.startsAt),
          endsAt: teamTimeToIso(draft.endsAt, draft.timeZone, original?.endsAt),
        } satisfies EventInput),
      },
      'saved',
    );
  }

  async function cancelScheduledEvent(id: number) {
    setError('');
    await writeEvent(`/api/events/${id}/cancel`, { method: 'POST' }, 'cancelled');
  }

  function cancelEvent(id: number) {
    if (!pending) cancel.mutate(id);
  }

  return (
    <>
      {(heading || canManage) && (
        <header className="flex flex-wrap items-center justify-between gap-4">
          {heading}
          {canManage && (
            <EventActions
              hasSeasons={seasons.length > 0}
              pending={pending}
              showForm={showForm}
              onCreate={startCreate}
            />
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
          {showForm &&
            (creatingOutreach ? (
              <CalendarOpportunity draft={form.state.values} onClose={closeForm} />
            ) : (
              <EventEditor
                form={form}
                seasons={seasons}
                editing={editingId !== null}
                pending={pending}
                error={error}
                onClose={closeForm}
              />
            ))}
        </section>
      )}
      {error && !showForm && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {children}
      {!listHidden && (
        <EventGroups
          events={events}
          now={now}
          canManage={canManage}
          pending={pending}
          onEdit={startEdit}
          onCancel={cancelEvent}
          onRemove={(id) => {
            if (!pending) remove.mutate(id);
          }}
          removalError={
            remove.isError ? { id: remove.variables, message: remove.error.message } : undefined
          }
        />
      )}
    </>
  );
}

function EventActions({
  hasSeasons,
  pending,
  showForm,
  onCreate,
}: {
  hasSeasons: boolean;
  pending: boolean;
  showForm: boolean;
  onCreate: () => void;
}) {
  return (
    <div className="ml-auto inline-flex">
      <Button
        type="button"
        size="lg"
        className={
          hasSeasons
            ? 'min-h-11 rounded-r-none motion-reduce:transition-none'
            : 'min-h-11 motion-reduce:transition-none'
        }
        onClick={onCreate}
        disabled={pending || !hasSeasons}
      >
        <Plus aria-hidden="true" /> Add event
      </Button>
      {hasSeasons && (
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
  );
}

function useEventForm({
  pending,
  onSave,
  onError,
}: {
  pending: boolean;
  onSave: (draft: EventForm) => void;
  onError: (message: string) => void;
}) {
  const { teamZone } = useTeamTimeZone();
  return useForm({
    defaultValues: emptyForm(teamZone, ''),
    onSubmit: ({ value }) => {
      if (pending) return;
      if (!isCompleteLocalDateTime(value.startsAt) || !isCompleteLocalDateTime(value.endsAt)) {
        onError('Choose a start and end date and time.');
        return;
      }
      onSave(value);
    },
  });
}

function EventEditor({
  form,
  seasons,
  editing,
  pending,
  error,
  onClose,
}: {
  form: ReturnType<typeof useEventForm>;
  seasons: Season[];
  editing: boolean;
  pending: boolean;
  error: string;
  onClose: () => void;
}) {
  const timeZone = useStore(form.store, (state) => state.values.timeZone);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{editing ? 'Edit event' : 'Add an event'}</CardTitle>
        <CardDescription>Enter times in {timeZone}.</CardDescription>
      </CardHeader>
      <CardContent className="border-t pt-5">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submitForm(form)}>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="event-name">Name</Label>
            <form.Field name="name">
              {(field) => <Input id="event-name" required {...stringField(field)} />}
            </form.Field>
          </div>
          <form.Field name="seasonId">
            {(field) => (
              <EventSelect
                id="event-season"
                label="Season"
                value={field.state.value}
                placeholder="Select a season"
                options={seasons.map(({ id, name }) => [String(id), name])}
                onChange={(value) => field.handleChange(value)}
              />
            )}
          </form.Field>
          <form.Field name="eventType">
            {(field) => (
              <EventSelect
                id="event-type"
                label="Type"
                value={field.state.value}
                options={Object.entries(eventLabels)}
                onChange={(value) => field.handleChange(value)}
              />
            )}
          </form.Field>
          <form.Field name="hourCategory">
            {(field) => (
              <EventSelect
                id="event-hour-category"
                label="Hour contribution"
                value={field.state.value}
                options={Object.entries(hourLabels)}
                onChange={(value) => field.handleChange(value)}
              />
            )}
          </form.Field>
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
          <div className="sm:col-span-2">
            <EventTimeZone
              value={timeZone}
              onChange={(zone) => form.setFieldValue('timeZone', zone)}
            />
          </div>
          <div className="space-y-2">
            <form.Field name="startsAt">
              {(field) => (
                <DateTimePicker
                  timeZone={timeZone}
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
                  timeZone={timeZone}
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
              {pending ? 'Saving…' : editing ? 'Save event' : 'Create event'}
            </Button>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function groupEvents(events: TeamEvent[], now: string) {
  const upcoming: TeamEvent[] = [];
  const previous: TeamEvent[] = [];
  const currentTime = Date.parse(now);
  for (const event of events) {
    if (event.status === 'scheduled' && Date.parse(event.startsAt) >= currentTime)
      upcoming.push(event);
    else previous.push(event);
  }
  upcoming.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  previous.sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  return { upcoming, previous };
}

function EventGroups({
  events,
  now,
  canManage,
  pending,
  onEdit,
  onCancel,
  onRemove,
  removalError,
}: {
  events: TeamEvent[];
  now: string;
  canManage: boolean;
  pending: boolean;
  onEdit: (event: TeamEvent) => void;
  onCancel: (id: number) => void;
  onRemove: (id: number) => void;
  removalError?: { id: number; message: string };
}) {
  const { upcoming, previous } = useMemo(() => groupEvents(events, now), [events, now]);

  function renderEvents(items: TeamEvent[], isUpcoming: boolean) {
    return items.map((event) => (
      <EventCard
        key={event.id}
        event={event}
        canManage={canManage}
        upcoming={isUpcoming}
        pending={pending}
        onEdit={() => onEdit(event)}
        onCancel={() => onCancel(event.id)}
        onRemove={() => onRemove(event.id)}
        removalError={removalError?.id === event.id ? removalError.message : undefined}
      />
    ));
  }

  return (
    <div className="max-w-3xl space-y-8">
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
              {renderEvents(upcoming, true)}
            </section>
          )}
          {previous.length > 0 && (
            <section aria-labelledby="previous-events-heading" className="space-y-3">
              <h2 id="previous-events-heading" className="text-lg font-medium">
                Past and cancelled events
              </h2>
              {renderEvents(previous, false)}
            </section>
          )}
        </>
      )}
    </div>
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

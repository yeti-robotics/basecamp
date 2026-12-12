'use client';

import { ChevronRight, Ellipsis, MapPin, Plus, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { DropdownMenu, Tabs } from 'radix-ui';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import type { AttendanceOverview } from '@/lib/attendance';
import {
  formatOutreachDate,
  type OutreachOpportunity,
  type OutreachView,
  outreachBody,
  outreachRequest,
} from '@/lib/outreach';
import { OpportunityForm } from './OpportunityForm';
import { Participants } from './Participants';
import { Programs } from './Programs';
import { SwapRequests } from './SwapRequests';

const easternTime = { timeZone: 'America/New_York' };
const eventDay = new Intl.DateTimeFormat('en-US', { ...easternTime, day: 'numeric' });
const eventMonth = new Intl.DateTimeFormat('en-US', { ...easternTime, month: 'short' });
const eventDate = new Intl.DateTimeFormat('en-US', { ...easternTime, dateStyle: 'full' });
const eventTime = new Intl.DateTimeFormat('en-US', { ...easternTime, timeStyle: 'short' });

function isRegistered(event: OutreachOpportunity) {
  return event.registeredAt !== null && event.withdrawnAt === null;
}

function hasOpening(event: OutreachOpportunity, now: number) {
  return event.registeredCount < event.capacity && Date.parse(event.registrationClosesAt) > now;
}

export function OutreachDashboard({
  view,
  overview,
  now,
}: {
  view: OutreachView;
  overview: AttendanceOverview | null;
  now: string;
}) {
  const router = useRouter();
  const [form, setForm] = useState<OutreachOpportunity | 'create' | null>(null);
  const [panel, setPanel] = useState<number | null>(null);
  const [programId, setProgramId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState('upcoming');
  const formContainer = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  useEffect(() => {
    if (!form) return;
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      formContainer.current?.focus();
    } else {
      formContainer.current?.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
    }
  }, [form]);
  const currentTime = Date.parse(now);
  const chronological = [...view.opportunities].sort(
    (first, second) => Date.parse(first.startsAt) - Date.parse(second.startsAt),
  );
  const upcoming = chronological.filter(
    (event) => event.status === 'scheduled' && Date.parse(event.startsAt) > currentTime,
  );
  const upcomingIds = new Set(upcoming.map(({ id }) => id));
  const history = chronological.filter((event) => !upcomingIds.has(event.id)).reverse();
  const student = view.canRegister && !view.canManage;
  const incomingIds = new Set(
    view.swaps
      .filter((swap) => swap.direction === 'incoming' && swap.status === 'pending')
      .map((swap) => swap.eventId),
  );
  const groups = student ? groupUpcoming(upcoming, incomingIds, view.seasonId, currentTime) : null;
  const tabs = [
    {
      value: 'upcoming',
      label: 'Upcoming',
      opportunities: upcoming,
      emptyMessage: 'No upcoming opportunities.',
    },
    {
      value: 'past',
      label: 'Past',
      opportunities: history,
      emptyMessage: 'No outreach history yet.',
    },
  ];

  async function mutate(event: OutreachOpportunity, action: 'register' | 'cancel') {
    setError('');
    setPending(true);
    try {
      await outreachRequest(`/${event.id}/${action}`, outreachBody('POST'));
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The opportunity could not be updated.');
    } finally {
      setPending(false);
    }
  }

  function eventList(events: OutreachOpportunity[], emptyMessage?: string) {
    return events.length ? (
      <ul className="divide-y rounded-xl border bg-card text-card-foreground">
        {events.map(opportunityRow)}
      </ul>
    ) : (
      <p className="rounded-xl border px-5 py-6 text-sm text-muted-foreground">{emptyMessage}</p>
    );
  }

  function opportunityRow(event: OutreachOpportunity) {
    const available = Math.max(0, event.capacity - event.registeredCount);
    const registered = isRegistered(event);
    const future = upcomingIds.has(event.id);
    const editable = view.canManage && future && event.seasonId === view.seasonId;
    const canRegister = view.canRegister && future && event.seasonId === view.seasonId;
    const canSwap = canRegister && event.programAllowsSwaps !== false;
    const open = Date.parse(event.registrationClosesAt) > currentTime;
    const swapOnly =
      canRegister && !registered && incomingIds.has(event.id) && !hasOpening(event, currentTime);
    const showSignup = canRegister && !registered && !swapOnly;
    return (
      <li key={event.id} className="p-4 sm:p-5">
        <article aria-labelledby={`opportunity-${event.id}`}>
          <div className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-start gap-x-4 gap-y-3 lg:grid-cols-[3.25rem_minmax(0,1fr)_11.5rem_12rem] lg:gap-x-6">
            <OpportunityDetails
              ready={ready}
              event={event}
              registered={registered}
              onProgram={(id) => {
                setProgramId(id);
                setActiveTab('programs');
                setPanel(null);
                window.scrollTo(0, 0);
              }}
            />
            {(future || registered) && (
              <div className="col-start-2 min-w-0 text-sm lg:col-start-3">
                {swapOnly ? (
                  <p className="font-medium">Respond before the event starts</p>
                ) : future ? (
                  <>
                    <p className="font-medium">
                      {available} of {event.capacity} spots available
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      Register by{' '}
                      <time dateTime={event.registrationClosesAt}>
                        {formatOutreachDate(event.registrationClosesAt)} ET
                      </time>
                    </p>
                  </>
                ) : (
                  <p className="font-medium">
                    {event.creditedHours > 0
                      ? `${event.creditedHours} hours approved`
                      : 'No hours credited'}
                  </p>
                )}
              </div>
            )}
            {(showSignup || view.canManage) && (
              <div className="col-span-2 flex flex-wrap items-center gap-2 lg:col-span-1 lg:col-start-4 lg:justify-end">
                {showSignup && (
                  <Button
                    disabled={!ready || pending || !hasOpening(event, currentTime)}
                    onClick={() => void mutate(event, 'register')}
                  >
                    {!open ? 'Registration closed' : available === 0 ? 'Full' : 'Sign up'}
                  </Button>
                )}
                {view.canManage && (
                  <Button
                    variant="outline"
                    disabled={!ready}
                    aria-expanded={panel === event.id}
                    onClick={() => setPanel(panel === event.id ? null : event.id)}
                  >
                    <Users aria-hidden="true" />
                    {panel === event.id ? 'Hide participants' : 'Participants'}
                  </Button>
                )}
                {editable && !event.programId && (
                  <OpportunityMenu
                    event={event}
                    ready={ready}
                    pending={pending}
                    formContainer={formContainer}
                    onEdit={() => setForm(event)}
                    onCancel={() => void mutate(event, 'cancel')}
                  />
                )}
              </div>
            )}
          </div>
          <SwapRequests
            eventId={event.id}
            canRequest={canSwap && registered}
            canRespond={canSwap}
            ready={ready}
            swaps={view.swaps.filter((swap) => swap.eventId === event.id)}
            onChanged={() => router.refresh()}
          />
          {view.canManage && panel === event.id && (
            <Participants
              opportunity={event}
              canChange={editable}
              canCredit={event.status === 'scheduled' && Date.parse(event.endsAt) <= currentTime}
              onChanged={() => router.refresh()}
            />
          )}
        </article>
      </li>
    );
  }

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">Outreach</h1>
        {view.canManage && (
          <Button size="lg" disabled={!ready || form !== null} onClick={() => setForm('create')}>
            <Plus aria-hidden="true" />
            Create opportunity
          </Button>
        )}
      </header>
      <div className="mt-6 space-y-6">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {view.canManage && form && (
          <div ref={formContainer} tabIndex={-1}>
            <OpportunityForm
              key={form === 'create' ? 'new' : form.id}
              opportunity={form === 'create' ? null : form}
              supervisors={view.supervisors}
              onClose={() => setForm(null)}
              onSaved={() => {
                if (form === 'create') {
                  setActiveTab('upcoming');
                  setPanel(null);
                }
                setForm(null);
                router.refresh();
              }}
            />
          </div>
        )}
        <Tabs.Root
          value={activeTab}
          onValueChange={(value) => {
            setActiveTab(value);
            setProgramId(null);
            setPanel(null);
          }}
        >
          <Tabs.List aria-label="Outreach opportunities" className="flex gap-1 border-b sm:gap-5">
            {tabs.map(({ value, label, opportunities }) => (
              <Tabs.Trigger
                disabled={!ready}
                key={value}
                value={value}
                className="-mb-px inline-flex items-center gap-1 border-b-2 border-transparent px-1 py-2.5 sm:gap-2 sm:px-2 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:border-primary data-[state=active]:text-foreground"
              >
                {label}{' '}
                <Badge variant="secondary">
                  {groups && value === 'upcoming' ? groups.actionCount : opportunities.length}
                </Badge>
              </Tabs.Trigger>
            ))}
            {(view.canManage || view.canRegister) && (
              <Tabs.Trigger
                disabled={!ready}
                value="programs"
                className="-mb-px border-b-2 border-transparent px-1 py-2.5 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:border-primary data-[state=active]:text-foreground sm:px-2"
              >
                Programs
              </Tabs.Trigger>
            )}
          </Tabs.List>
          <Tabs.Content value="programs" className="mt-4">
            <Programs view={view} now={now} programId={programId} select={setProgramId} />
          </Tabs.Content>
          {tabs.map(({ value, opportunities, emptyMessage }) => (
            <Tabs.Content
              key={value}
              value={value}
              className="mt-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {value === 'past' && !view.canManage && (
                <h2 className="sr-only">Participation history</h2>
              )}
              {groups && value === 'upcoming' ? (
                <StudentUpcoming
                  groups={groups}
                  ready={ready}
                  eventList={eventList}
                  upcoming={upcoming}
                  emptyMessage={emptyMessage}
                />
              ) : (
                eventList(opportunities, emptyMessage)
              )}
            </Tabs.Content>
          ))}
        </Tabs.Root>
        {view.canRegister && <SeasonProgress overview={overview} />}
      </div>
    </>
  );
}

function OpportunityMenu({
  event,
  ready,
  pending,
  formContainer,
  onEdit,
  onCancel,
}: {
  event: OutreachOpportunity;
  ready: boolean;
  pending: boolean;
  formContainer: RefObject<HTMLDivElement | null>;
  onEdit: () => void;
  onCancel: () => void;
}) {
  const editFromMenu = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="outline"
          size="icon"
          disabled={!ready}
          ref={trigger}
          aria-label={`Actions for ${event.name}`}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          onCloseAutoFocus={(event) => {
            if (confirming) {
              event.preventDefault();
              return;
            }
            if (!editFromMenu.current) return;
            editFromMenu.current = false;
            const name =
              formContainer.current?.querySelector<HTMLInputElement>('input[name="name"]');
            if (name) {
              event.preventDefault();
              if (window.matchMedia?.('(pointer: coarse)').matches) formContainer.current?.focus();
              else name.focus();
            }
          }}
          className="z-50 min-w-40 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md"
        >
          <DropdownMenu.Item
            className="cursor-pointer rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
            onSelect={() => {
              editFromMenu.current = true;
              onEdit();
            }}
          >
            Edit opportunity
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className="cursor-pointer rounded-md px-2 py-1.5 text-destructive outline-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-destructive/10"
            disabled={!ready || pending}
            onSelect={() => setConfirming(true)}
          >
            Cancel opportunity
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
      {confirming && (
        <ConfirmDialog
          title={`Cancel “${event.name}”?`}
          description="It will remain visible as cancelled."
          confirmLabel="Cancel opportunity"
          returnFocusRef={trigger}
          onClose={() => setConfirming(false)}
          onConfirm={onCancel}
        />
      )}
    </DropdownMenu.Root>
  );
}

function groupUpcoming(
  upcoming: OutreachOpportunity[],
  incomingIds: Set<number>,
  seasonId: OutreachView['seasonId'],
  currentTime: number,
) {
  const requests: OutreachOpportunity[] = [];
  const commitments: OutreachOpportunity[] = [];
  const openings: OutreachOpportunity[] = [];

  for (const event of upcoming) {
    if (isRegistered(event)) commitments.push(event);
    else if (event.seasonId === seasonId) {
      if (incomingIds.has(event.id)) requests.push(event);
      else if (hasOpening(event, currentTime)) openings.push(event);
    }
  }
  const actionCount = requests.length + openings.length;
  return { requests, commitments, openings, actionCount };
}

function StudentUpcoming({
  groups,
  ready,
  eventList,
  upcoming,
  emptyMessage,
}: {
  groups: ReturnType<typeof groupUpcoming>;
  ready: boolean;
  eventList: (events: OutreachOpportunity[], emptyMessage?: string) => ReactNode;
  upcoming: OutreachOpportunity[];
  emptyMessage: string;
}) {
  const [showAll, setShowAll] = useState(false);
  const { requests, commitments, openings, actionCount } = groups;
  return (
    <div className="space-y-5">
      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={showAll}
          disabled={!ready}
          onChange={(event) => setShowAll(event.target.checked)}
          className="size-4 accent-primary"
        />
        Show all upcoming events
      </label>
      {showAll ? (
        eventList(upcoming, emptyMessage)
      ) : (
        <>
          {requests.length > 0 && (
            <section>
              <h2 className="mb-2 font-semibold">Swap requests ({requests.length})</h2>
              {eventList(requests)}
            </section>
          )}
          {commitments.length > 0 && (
            <details className="group">
              <summary className="flex w-fit cursor-pointer items-center gap-1 font-semibold">
                <ChevronRight aria-hidden="true" className="size-4 group-open:rotate-90" />
                My commitments ({commitments.length})
              </summary>
              <div className="mt-2">{eventList(commitments)}</div>
            </details>
          )}
          {openings.length > 0 && (
            <section>
              <h2 className="mb-2 font-semibold">Open opportunities ({openings.length})</h2>
              {eventList(openings)}
            </section>
          )}
          {actionCount === 0 && eventList([], 'No open opportunities or swap requests right now.')}
        </>
      )}
    </div>
  );
}

function OpportunityDetails({
  ready,
  event,
  registered,
  onProgram,
}: {
  event: OutreachOpportunity;
  registered: boolean;
  ready: boolean;
  onProgram: (id: number) => void;
}) {
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  const date = eventDate.format(start);
  return (
    <>
      <time
        dateTime={event.startsAt}
        className="flex flex-col items-center rounded-lg border bg-muted/40 px-1 py-2 text-center leading-none"
      >
        <span className="sr-only">{date}</span>
        <span aria-hidden="true" className="text-xs font-medium uppercase text-muted-foreground">
          {eventMonth.format(start)}
        </span>
        <span aria-hidden="true" className="mt-1 text-xl font-semibold tabular-nums">
          {eventDay.format(start)}
        </span>
      </time>
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2
            id={`opportunity-${event.id}`}
            className="break-words text-lg font-semibold leading-snug"
          >
            {event.name}
          </h2>
          {event.programId != null && (
            <button
              type="button"
              disabled={!ready}
              className="text-sm text-primary underline underline-offset-4"
              onClick={() => event.programId && onProgram(event.programId)}
            >
              View program
            </button>
          )}
          {event.status === 'cancelled' && <Badge variant="destructive">Cancelled</Badge>}
          {registered && (
            <Badge variant="secondary" className="capitalize">
              {event.attendanceOutcome ?? 'Registered'}
            </Badge>
          )}
          {event.withdrawnAt && <Badge variant="outline">Withdrawn</Badge>}
        </div>
        <div className="space-y-1 text-sm text-muted-foreground">
          <p className="flex items-start gap-1.5 break-words">
            <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">
              {event.location} · {event.seasonName}
            </span>
          </p>
          <p>
            {date} · {eventTime.format(start)} –{' '}
            {date === eventDate.format(end)
              ? eventTime.format(end)
              : formatOutreachDate(event.endsAt)}{' '}
            ET
          </p>
          <p>Supervising mentor: {event.supervisor ?? 'Unassigned'}</p>
        </div>
        {event.description && (
          <p className="whitespace-pre-wrap break-words text-sm">{event.description}</p>
        )}
      </div>
    </>
  );
}

function SeasonProgress({ overview }: { overview: AttendanceOverview | null }) {
  const required = overview?.requirements?.outreach;
  const credited = overview?.hours.outreach;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Season outreach progress</CardTitle>
        <CardDescription>{overview?.season?.name ?? 'Current season'}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {credited === undefined ? (
          <p>Progress could not be loaded.</p>
        ) : (
          <>
            <p>
              {required
                ? `${credited} of ${required} hours credited`
                : `${credited} hours credited`}
            </p>
            {required && (
              <Progress
                value={Math.min(100, (credited / required) * 100)}
                aria-label="Season outreach progress"
                aria-valuetext={`${credited} of ${required} hours`}
              />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

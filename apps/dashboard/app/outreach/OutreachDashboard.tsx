'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const currentTime = Date.parse(now);
  const required = overview?.requirements?.outreach;
  const credited = overview?.hours.outreach;
  const upcoming = view.opportunities.filter(
    (event) => event.status === 'scheduled' && Date.parse(event.startsAt) > currentTime,
  );
  const history = view.opportunities.filter((event) => !upcoming.includes(event)).reverse();

  async function mutate(event: OutreachOpportunity, action: 'register' | 'withdraw' | 'cancel') {
    if (action === 'cancel' && !window.confirm(`Cancel “${event.name}”?`)) return;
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

  function opportunityCard(event: OutreachOpportunity) {
    const available = Math.max(0, event.capacity - event.registeredCount);
    const registered = event.registeredAt !== null && event.withdrawnAt === null;
    const future = Date.parse(event.startsAt) > currentTime && event.status === 'scheduled';
    const editable = view.canManage && future && event.seasonId === view.seasonId;
    const canRegister = view.canRegister && future && event.seasonId === view.seasonId;
    const open = Date.parse(event.registrationClosesAt) > currentTime;
    return (
      <Card key={event.id}>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{event.name}</CardTitle>
            {event.status === 'cancelled' && <Badge variant="destructive">Cancelled</Badge>}
            {registered && <Badge variant="secondary">Registered</Badge>}
            {event.withdrawnAt && <Badge variant="outline">Withdrawn</Badge>}
          </div>
          <CardDescription>
            {event.seasonName} · {event.location}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            {formatOutreachDate(event.startsAt)} – {formatOutreachDate(event.endsAt)} ET
          </p>
          {event.description && (
            <p className="whitespace-pre-wrap break-words">{event.description}</p>
          )}
          <p>Supervising mentor: {event.supervisor}</p>
          {future && (
            <p>
              {available} of {event.capacity} spots available · Register by{' '}
              {formatOutreachDate(event.registrationClosesAt)} ET
            </p>
          )}
          {registered && !future && (
            <p>
              {event.creditedHours > 0
                ? `${event.creditedHours} hours approved`
                : 'No hours credited'}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {canRegister &&
              (registered ? (
                <Button
                  variant="outline"
                  disabled={!ready || pending}
                  onClick={() => void mutate(event, 'withdraw')}
                >
                  Withdraw
                </Button>
              ) : (
                <Button
                  disabled={!ready || pending || !open || available === 0}
                  onClick={() => void mutate(event, 'register')}
                >
                  {!open ? 'Registration closed' : available === 0 ? 'Full' : 'Sign up'}
                </Button>
              ))}
            {editable && (
              <>
                <Button variant="outline" disabled={!ready} onClick={() => setForm(event)}>
                  Edit opportunity
                </Button>
                <Button
                  variant="outline"
                  disabled={!ready || pending}
                  onClick={() => void mutate(event, 'cancel')}
                >
                  Cancel opportunity
                </Button>
              </>
            )}
            {view.canManage && (
              <Button
                variant="outline"
                disabled={!ready}
                aria-expanded={panel === event.id}
                onClick={() => setPanel(panel === event.id ? null : event.id)}
              >
                {panel === event.id ? 'Hide participants' : 'Participants'}
              </Button>
            )}
          </div>
          {view.canManage && panel === event.id && (
            <Participants
              opportunity={event}
              canChange={editable}
              canCredit={event.status === 'scheduled' && Date.parse(event.endsAt) <= currentTime}
              onChanged={() => router.refresh()}
            />
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mt-8 space-y-8 [--primary:#228CBF] [@media(hover:hover)]:[&_[data-slot=button][data-variant=default]:hover]:bg-[#3898c5]">
      {view.canRegister && (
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
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {view.canManage && (
        <div className="space-y-4">
          {!form && (
            <Button disabled={!ready} onClick={() => setForm('create')}>
              Create opportunity
            </Button>
          )}
          {form && (
            <OpportunityForm
              key={form === 'create' ? 'new' : form.id}
              opportunity={form === 'create' ? null : form}
              supervisors={view.supervisors}
              onClose={() => setForm(null)}
              onSaved={() => {
                setForm(null);
                router.refresh();
              }}
            />
          )}
        </div>
      )}
      <section className="space-y-4" aria-labelledby="upcoming-outreach">
        <h2 id="upcoming-outreach" className="text-xl font-semibold">
          Upcoming opportunities
        </h2>
        {upcoming.length ? (
          upcoming.map(opportunityCard)
        ) : (
          <p className="text-sm text-muted-foreground">No upcoming opportunities.</p>
        )}
      </section>
      <section className="space-y-4" aria-labelledby="outreach-history">
        <h2 id="outreach-history" className="text-xl font-semibold">
          {view.canManage ? 'Past opportunities' : 'Participation history'}
        </h2>
        {history.length ? (
          history.map(opportunityCard)
        ) : (
          <p className="text-sm text-muted-foreground">No outreach history yet.</p>
        )}
      </section>
    </div>
  );
}

'use client';

import type { OpportunityInput } from '@repo/contracts/outreach';
import { useForm } from '@tanstack/react-form';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { teamTimeToIso, toLocalDateTimeInput } from '@/lib/dates';
import { type OutreachOpportunity, type OutreachPerson, writeOutreach } from '@/lib/outreach';
import { stringField, submitForm } from '@/lib/submit-form';
import { TEAM_TIME_ZONE } from '@/lib/team-time-zone';
import { EventTimeZone } from '../events/EventTimeZone';
import { useOutreachAction } from './queries';

type OpportunityDefaults = Partial<
  Record<'name' | 'location' | 'description' | 'timeZone' | 'startsAt' | 'endsAt', string>
>;

function initialValues(
  opportunity: OutreachOpportunity | null,
  defaults: OpportunityDefaults = {},
) {
  return {
    name: opportunity?.name ?? defaults.name ?? '',
    location: opportunity?.location ?? defaults.location ?? '',
    description: opportunity?.description ?? defaults.description ?? '',
    startsAt: opportunity
      ? toLocalDateTimeInput(opportunity.startsAt, 16, opportunity.timeZone ?? TEAM_TIME_ZONE)
      : (defaults.startsAt ?? ''),
    endsAt: opportunity
      ? toLocalDateTimeInput(opportunity.endsAt, 16, opportunity.timeZone ?? TEAM_TIME_ZONE)
      : (defaults.endsAt ?? ''),
    registrationClosesAt: opportunity
      ? toLocalDateTimeInput(
          opportunity.registrationClosesAt,
          16,
          opportunity.timeZone ?? TEAM_TIME_ZONE,
        )
      : '',
    capacity: String(opportunity?.capacity ?? ''),
    supervisor: opportunity?.supervisorUserId ?? '',
  };
}

export function OpportunityForm({
  opportunity,
  defaults,
  supervisors,
  onSaved,
  onClose,
}: {
  opportunity: OutreachOpportunity | null;
  defaults?: OpportunityDefaults;
  supervisors: OutreachPerson[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const { run, pending, error } = useOutreachAction();
  const [timeZone, setTimeZone] = useState(
    opportunity?.timeZone ?? defaults?.timeZone ?? TEAM_TIME_ZONE,
  );
  const currentSupervisorId = opportunity?.supervisorUserId;
  const currentSupervisorIsListed = supervisors.some(({ id }) => id === currentSupervisorId);

  const form = useForm({
    defaultValues: initialValues(opportunity, defaults),
    onSubmit: ({ value }) => {
      const supervisorId = value.supervisor || null;
      run(async () => {
        await writeOutreach(opportunity ? `/${opportunity.id}` : '', opportunity ? 'PUT' : 'POST', {
          timeZone: timeZone === TEAM_TIME_ZONE ? null : timeZone,
          name: value.name,
          location: value.location,
          description: value.description,
          startsAt: teamTimeToIso(value.startsAt, timeZone, opportunity?.startsAt),
          endsAt: teamTimeToIso(value.endsAt, timeZone, opportunity?.endsAt),
          registrationClosesAt: teamTimeToIso(
            value.registrationClosesAt,
            timeZone,
            opportunity?.registrationClosesAt,
          ),
          capacity: Number(value.capacity),
          supervisorUserId: supervisorId === currentSupervisorId ? undefined : supervisorId,
        } satisfies OpportunityInput);
        onSaved();
        if (opportunity) return { events: [opportunity.id] };
      });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{opportunity ? 'Edit opportunity' : 'Create opportunity'}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submitForm(form)} className="grid gap-4 sm:grid-cols-2">
          <label htmlFor="outreach-name" className="grid gap-2 text-sm font-medium">
            Name
            <form.Field name="name">
              {(input) => <Input id="outreach-name" {...stringField(input)} required />}
            </form.Field>
          </label>
          <label htmlFor="outreach-location" className="grid gap-2 text-sm font-medium">
            Location
            <form.Field name="location">
              {(input) => <Input id="outreach-location" {...stringField(input)} required />}
            </form.Field>
          </label>
          <EventTimeZone value={timeZone} onChange={setTimeZone} />
          <form.Field name="description">
            {(input) => (
              <label className="grid gap-2 text-sm font-medium sm:col-span-2">
                Description
                <textarea
                  className="min-h-20 rounded-lg border border-input bg-transparent px-3 py-2"
                  {...stringField(input)}
                />
              </label>
            )}
          </form.Field>
          {(
            [
              ['startsAt', 'Start'],
              ['endsAt', 'End'],
              ['registrationClosesAt', 'Registration deadline'],
            ] as const
          ).map(([field, label]) => (
            <label
              key={field}
              htmlFor={`outreach-${field}`}
              className="grid min-w-0 gap-2 text-sm font-medium"
            >
              {label}
              <form.Field name={field}>
                {(input) => (
                  <Input
                    {...stringField(input)}
                    id={`outreach-${field}`}
                    type="datetime-local"
                    required
                  />
                )}
              </form.Field>
            </label>
          ))}
          <label htmlFor="outreach-capacity" className="grid gap-2 text-sm font-medium">
            Capacity
            <form.Field name="capacity">
              {(input) => (
                <Input
                  id="outreach-capacity"
                  {...stringField(input)}
                  type="number"
                  min={1}
                  max={10000}
                  required
                />
              )}
            </form.Field>
          </label>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="outreach-supervisor">Supervising mentor (optional)</Label>
            <form.Field name="supervisor">
              {(input) => (
                <select
                  id="outreach-supervisor"
                  {...stringField(input)}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">Unassigned</option>
                  {currentSupervisorId && !currentSupervisorIsListed && (
                    <option value={currentSupervisorId}>{opportunity?.supervisor}</option>
                  )}
                  {supervisors.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              )}
            </form.Field>
          </div>
          <p className="text-sm text-muted-foreground sm:col-span-2">Enter times in {timeZone}.</p>
          {error && (
            <Alert className="sm:col-span-2" variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button disabled={pending} type="submit">
              {pending ? 'Saving…' : 'Save opportunity'}
            </Button>
            <Button variant="outline" disabled={pending} type="button" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

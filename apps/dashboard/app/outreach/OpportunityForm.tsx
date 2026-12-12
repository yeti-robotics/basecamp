'use client';

import { type FormEvent, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toLocalDateTimeInput } from '@/lib/dates';
import {
  type OutreachOpportunity,
  type OutreachPerson,
  outreachBody,
  outreachRequest,
} from '@/lib/outreach';

export function OpportunityForm({
  opportunity,
  defaults,
  supervisors,
  onSaved,
  onClose,
}: {
  opportunity: OutreachOpportunity | null;
  defaults?: Partial<Record<'name' | 'location' | 'description' | 'startsAt' | 'endsAt', string>>;
  supervisors: OutreachPerson[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const currentSupervisorId = opportunity?.supervisorUserId;
  const currentSupervisorIsListed = supervisors.some(({ id }) => id === currentSupervisorId);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (field: string) => String(form.get(field) ?? '');
    const supervisorId = text('supervisor') || null;
    setPending(true);
    setError('');
    try {
      await outreachRequest(
        opportunity ? `/${opportunity.id}` : '',
        outreachBody(opportunity ? 'PUT' : 'POST', {
          name: text('name'),
          location: text('location'),
          description: text('description'),
          startsAt: new Date(text('startsAt')).toISOString(),
          endsAt: new Date(text('endsAt')).toISOString(),
          registrationClosesAt: new Date(text('registrationClosesAt')).toISOString(),
          capacity: Number(text('capacity')),
          supervisorUserId: supervisorId === currentSupervisorId ? undefined : supervisorId,
        }),
      );
      onSaved();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the opportunity.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{opportunity ? 'Edit opportunity' : 'Create opportunity'}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          <label htmlFor="outreach-name" className="grid gap-2 text-sm font-medium">
            Name
            <Input
              id="outreach-name"
              name="name"
              defaultValue={opportunity?.name ?? defaults?.name}
              required
            />
          </label>
          <label htmlFor="outreach-location" className="grid gap-2 text-sm font-medium">
            Location
            <Input
              id="outreach-location"
              name="location"
              defaultValue={opportunity?.location ?? defaults?.location}
              required
            />
          </label>
          <label className="grid gap-2 text-sm font-medium sm:col-span-2">
            Description
            <textarea
              className="min-h-20 rounded-lg border border-input bg-transparent px-3 py-2"
              name="description"
              defaultValue={opportunity?.description ?? defaults?.description ?? ''}
            />
          </label>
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
              <Input
                name={field}
                id={`outreach-${field}`}
                type="datetime-local"
                defaultValue={
                  opportunity
                    ? toLocalDateTimeInput(opportunity[field])
                    : field === 'registrationClosesAt'
                      ? ''
                      : (defaults?.[field] ?? '')
                }
                required
              />
            </label>
          ))}
          <label htmlFor="outreach-capacity" className="grid gap-2 text-sm font-medium">
            Capacity
            <Input
              id="outreach-capacity"
              name="capacity"
              type="number"
              min={1}
              max={10000}
              defaultValue={opportunity?.capacity}
              required
            />
          </label>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="outreach-supervisor">Supervising mentor (optional)</Label>
            <select
              id="outreach-supervisor"
              name="supervisor"
              defaultValue={currentSupervisorId ?? ''}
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
          </div>
          <p className="text-sm text-muted-foreground sm:col-span-2">
            Enter times in your local time. Opportunities are displayed in Eastern time.
          </p>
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

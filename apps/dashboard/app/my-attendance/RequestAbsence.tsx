'use client';

import { useForm, useStore } from '@tanstack/react-form';
import { CircleAlert } from 'lucide-react';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useHydrated } from '@/hooks/use-hydrated';
import { meetingDateTime, type OwnAbsenceRequests } from '@/lib/absence-requests';
import { stringField, submitForm } from '@/lib/submit-form';
import { runAction } from '@/lib/use-server-mutation';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';
import { requestAbsence } from './actions';

export function RequestAbsence({ meetings }: Pick<OwnAbsenceRequests, 'meetings'>) {
  const { teamZone } = useTeamTimeZone();
  const ready = useHydrated();
  const [error, setError] = useState<string | null>();
  const form = useForm({
    defaultValues: { eventId: '', reason: '' },
    onSubmit: async ({ value, formApi }) => {
      const data = new FormData();
      data.set('eventId', value.eventId);
      data.set('reason', value.reason);
      const message = await runAction(requestAbsence(data));
      setError(message);
      if (message === null) formApi.reset();
    },
  });
  const pending = useStore(form.store, (state) => state.isSubmitting);

  return (
    <form method="post" onSubmit={submitForm(form)} className="space-y-4">
      <fieldset disabled={!ready || pending} className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="absence-meeting">Meeting</Label>
          <form.Field name="eventId">
            {(field) => (
              <select
                id="absence-meeting"
                {...stringField(field)}
                className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-ring sm:text-sm"
                required
              >
                <option value="" disabled>
                  Choose a meeting
                </option>
                {meetings.map((meeting) => (
                  <option key={meeting.id} value={meeting.id}>
                    {meeting.name} · {meetingDateTime(meeting, teamZone)}
                  </option>
                ))}
              </select>
            )}
          </form.Field>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="absence-reason">Reason</Label>
          <form.Field name="reason">
            {(field) => (
              <textarea
                id="absence-reason"
                {...stringField(field)}
                className="min-h-20 rounded-md border border-input bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-ring sm:text-sm"
                aria-describedby="absence-reason-help"
                maxLength={500}
                required
              />
            )}
          </form.Field>
          <p id="absence-reason-help" className="text-xs text-muted-foreground">
            Keep it brief. Mentors and Team Admins can read this request.
          </p>
        </div>
        {error && (
          <Alert variant="destructive" className="border-destructive/40">
            <CircleAlert aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Button type="submit" variant="outline" className="h-11 w-fit">
          {pending ? 'Sending…' : 'Send request'}
        </Button>
      </fieldset>
      {error === null && !pending && (
        <p role="status" className="text-sm">
          Absence request sent.
        </p>
      )}
    </form>
  );
}

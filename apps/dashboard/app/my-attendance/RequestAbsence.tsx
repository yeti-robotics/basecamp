'use client';

import { useForm } from '@tanstack/react-form';
import { CircleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { attendanceDateTime, type OwnAbsenceRequests, saveAbsence } from '@/lib/absence-requests';
import { stringField, submitForm } from '@/lib/submit-form';
import { useServerMutation } from '@/lib/use-server-mutation';

export function RequestAbsence({ meetings }: Pick<OwnAbsenceRequests, 'meetings'>) {
  const router = useRouter();
  const request = useServerMutation({
    mutationFn: (body: { eventId: number; reason: string }) => saveAbsence('', 'POST', body),
    onSuccess: () => router.refresh(),
  });
  const { isPending: pending, error } = request;

  const form = useForm({
    defaultValues: { meeting: '', reason: '' },
    onSubmit: ({ value, formApi }) => {
      if (pending) return;
      request.mutate(
        { eventId: Number(value.meeting), reason: value.reason.trim() },
        { onSuccess: () => formApi.reset() },
      );
    },
  });

  return (
    <form onSubmit={submitForm(form)} className="space-y-4">
      <fieldset disabled={pending} className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="absence-meeting">Meeting</Label>
          <form.Field name="meeting">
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
                    {meeting.name} · {attendanceDateTime.format(new Date(meeting.startsAt))}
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
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}
        <Button type="submit" variant="outline" className="h-11 w-fit">
          {pending ? 'Sending…' : 'Send request'}
        </Button>
      </fieldset>
      {request.isSuccess && !error && (
        <p role="status" className="text-sm">
          Absence request sent.
        </p>
      )}
    </form>
  );
}

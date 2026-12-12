'use client';

import { useMutation } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { attendanceDateTime, type OwnAbsenceRequests, saveAbsence } from '@/lib/absence-requests';

export function RequestAbsence({ meetings }: Pick<OwnAbsenceRequests, 'meetings'>) {
  const router = useRouter();
  const request = useMutation({
    mutationFn: (body: { eventId: number; reason: string }) => saveAbsence('', 'POST', body),
    onSuccess(failure) {
      if (!failure) router.refresh();
    },
  });
  const { isPending: pending, data: error } = request;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const failure = await request.mutateAsync({
      eventId: Number(data.get('meeting')),
      reason: String(data.get('reason')).trim(),
    });
    if (!failure) form.reset();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset disabled={pending} className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="absence-meeting">Meeting</Label>
          <select
            id="absence-meeting"
            name="meeting"
            className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-ring sm:text-sm"
            required
            defaultValue=""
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
        </div>
        <div className="grid gap-2">
          <Label htmlFor="absence-reason">Reason</Label>
          <textarea
            id="absence-reason"
            name="reason"
            className="min-h-20 rounded-md border border-input bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-ring sm:text-sm"
            aria-describedby="absence-reason-help"
            maxLength={500}
            required
          />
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
      {request.isSuccess && !error && (
        <p role="status" className="text-sm">
          Absence request sent.
        </p>
      )}
    </form>
  );
}

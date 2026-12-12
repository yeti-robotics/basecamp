'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AttendanceHistoryEntry } from '@/lib/attendance-records';
import { downloadCsv, toCsv } from '@/lib/csv';
import { toLocalDateTimeInput } from '@/lib/dates';
import {
  formatOutreachDate,
  type OutreachOpportunity,
  type OutreachParticipant,
  type OutreachPerson,
  outreachBody,
  outreachRequest,
} from '@/lib/outreach';

export function Participants({
  opportunity,
  canChange,
  canCredit,
  onChanged,
}: {
  opportunity: OutreachOpportunity;
  canChange: boolean;
  canCredit: boolean;
  onChanged: () => void;
}) {
  const [participants, setParticipants] = useState<OutreachParticipant[] | null>(null);
  const [eligible, setEligible] = useState<OutreachPerson[]>([]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [history, setHistory] = useState<{
    userId: string;
    entries: AttendanceHistoryEntry[];
  } | null>(null);
  const path = `/${opportunity.id}`;
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([
      outreachRequest<OutreachParticipant[]>(`${path}/participants`, options),
      canChange ? outreachRequest<OutreachPerson[]>(`${path}/eligible-participants`, options) : [],
    ])
      .then(([rows, members]) => {
        if (!controller.signal.aborted) {
          setParticipants(rows);
          setEligible(members);
        }
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [path, canChange]);

  async function action(operation: () => Promise<unknown>, refresh = true) {
    setError('');
    setPending(true);
    try {
      await operation();
      if (refresh) {
        setParticipants(await outreachRequest<OutreachParticipant[]>(`${path}/participants`));
        setEditing(null);
        setHistory(null);
        onChanged();
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Participant changes could not be saved.');
    } finally {
      setPending(false);
    }
  }

  const participantPath = (userId: string) => `${path}/participants/${encodeURIComponent(userId)}`;
  const add = (userId: string) =>
    action(() =>
      outreachRequest(participantPath(userId), outreachBody('POST', { registered: true })),
    );

  function approve(event: FormEvent<HTMLFormElement>, participant: OutreachParticipant) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action(() =>
      outreachRequest(
        `${participantPath(participant.userId)}/credit`,
        outreachBody(participant.attendanceId ? 'PATCH' : 'POST', {
          checkedInAt: new Date(String(form.get('start'))).toISOString(),
          checkedOutAt: new Date(String(form.get('end'))).toISOString(),
          reason: String(form.get('reason') ?? ''),
        }),
      ),
    );
  }

  function showHistory(participant: OutreachParticipant) {
    void action(async () => {
      const response = await fetch(`/api/attendance/records/${participant.attendanceId}/history`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Could not load credit history.');
      setHistory({
        userId: participant.userId,
        entries: (await response.json()) as AttendanceHistoryEntry[],
      });
    }, false);
  }

  function exportReport() {
    if (!participants) return;
    downloadCsv(
      `outreach-${opportunity.id}.csv`,
      toCsv([
        [
          'Season',
          'Opportunity',
          'Member',
          'Registration (UTC)',
          'Withdrawal (UTC)',
          'Hours',
          'Actual start (UTC)',
          'Actual end (UTC)',
          'Attendance',
        ],
        ...participants.map((person) => [
          opportunity.seasonName,
          opportunity.name,
          person.name,
          person.registeredAt,
          person.withdrawnAt,
          person.creditedHours,
          person.checkedInAt,
          person.checkedOutAt,
          person.withdrawnAt ? 'Withdrawn' : (person.attendanceOutcome ?? 'Unmarked'),
        ]),
      ]),
    );
  }

  return (
    <section aria-label="Participants" className="mt-4 space-y-4 border-t pt-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {!participants && !error && <p role="status">Loading participants…</p>}
      {participants && (
        <>
          <Button type="button" variant="outline" onClick={exportReport}>
            Export participation CSV
          </Button>
          {canChange && (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const userId = new FormData(event.currentTarget).get('member');
                if (typeof userId === 'string') void add(userId);
              }}
            >
              <label className="grid w-full gap-2 text-sm font-medium sm:w-auto">
                Add eligible student
                <select
                  name="member"
                  required
                  defaultValue=""
                  className="h-10 rounded-lg border border-input bg-background px-3"
                >
                  <option value="">Choose student</option>
                  {eligible
                    .filter(
                      (person) =>
                        !participants.some((row) => row.userId === person.id && !row.withdrawnAt),
                    )
                    .map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.name}
                      </option>
                    ))}
                </select>
              </label>
              <Button type="submit" disabled={pending}>
                Add participant
              </Button>
            </form>
          )}
          {participants.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody has registered yet.</p>
          ) : (
            <ul className="space-y-3">
              {participants.map((person) => (
                <li key={person.userId} className="space-y-3 rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{person.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {person.withdrawnAt
                          ? 'Withdrawn'
                          : person.attendanceId
                            ? `${person.creditedHours} hours approved`
                            : person.attendanceOutcome
                              ? person.attendanceOutcome[0]?.toUpperCase() +
                                person.attendanceOutcome.slice(1)
                              : 'Registered'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {canCredit &&
                        !person.withdrawnAt &&
                        (!person.attendanceOutcome || person.attendanceOutcome === 'present') && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={pending}
                            onClick={() => setEditing(person.userId)}
                          >
                            {person.attendanceId ? 'Correct hours' : 'Approve hours'}
                          </Button>
                        )}
                      {person.attendanceId && (
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={pending}
                          onClick={() => showHistory(person)}
                        >
                          Credit history
                        </Button>
                      )}
                    </div>
                  </div>
                  {editing === person.userId && (
                    <form
                      className="grid gap-3 sm:grid-cols-2"
                      onSubmit={(event) => approve(event, person)}
                    >
                      <label htmlFor="credit-start" className="grid min-w-0 gap-2 text-sm">
                        Actual start
                        <Input
                          name="start"
                          id="credit-start"
                          type="datetime-local"
                          step={0.001}
                          defaultValue={toLocalDateTimeInput(
                            person.checkedInAt ?? opportunity.startsAt,
                            23,
                          )}
                          required
                        />
                      </label>
                      <label htmlFor="credit-end" className="grid min-w-0 gap-2 text-sm">
                        Actual end
                        <Input
                          name="end"
                          id="credit-end"
                          type="datetime-local"
                          step={0.001}
                          defaultValue={toLocalDateTimeInput(
                            person.checkedOutAt ?? opportunity.endsAt,
                            23,
                          )}
                          required
                        />
                      </label>
                      <label htmlFor="credit-reason" className="grid gap-2 text-sm sm:col-span-2">
                        Reason
                        <Input id="credit-reason" name="reason" required maxLength={500} />
                      </label>
                      <div className="flex gap-2 sm:col-span-2">
                        <Button type="submit" disabled={pending}>
                          Save credit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={pending}
                          onClick={() => setEditing(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  )}
                  {history?.userId === person.userId && (
                    <ol aria-label="Credit audit history" className="space-y-2 text-sm">
                      {history.entries.map((entry) => (
                        <li key={entry.id}>
                          {entry.reason} · {entry.actorName ?? 'Former member'} ·{' '}
                          {formatOutreachDate(entry.createdAt)}
                          {entry.before?.checkedOutAt && (
                            <p>
                              Previous time: {formatOutreachDate(entry.before.checkedInAt)} –{' '}
                              {formatOutreachDate(entry.before.checkedOutAt)} ET
                            </p>
                          )}
                          {entry.after?.checkedOutAt && (
                            <p>
                              Approved time: {formatOutreachDate(entry.after.checkedInAt)} –{' '}
                              {formatOutreachDate(entry.after.checkedOutAt)} ET
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

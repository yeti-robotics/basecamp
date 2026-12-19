'use client';

import { useForm } from '@tanstack/react-form';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { downloadCsv, toCsv } from '@/lib/csv';
import { teamTimeToIso, toLocalDateTimeInput } from '@/lib/dates';
import {
  formatOutreachDate,
  type OutreachOpportunity,
  type OutreachParticipant,
  writeOutreach,
} from '@/lib/outreach';
import { useRecordHistory } from '@/lib/record-history';
import { stringField, submitForm } from '@/lib/submit-form';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';
import { CreditTime } from './CreditTimes';
import { useOpportunityPanel, useOutreachAction } from './queries';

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
  const { teamZone, zoneLabel } = useTeamTimeZone();
  const timeZone = opportunity.timeZone ?? teamZone;
  const [editing, setEditing] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<number | null>(null);
  const path = `/${opportunity.id}`;
  const rows = useOpportunityPanel(opportunity.id, 'participants');
  const picker = useOpportunityPanel(opportunity.id, 'eligible-participants', canChange);
  const participants = rows.isError ? undefined : rows.data;
  const history = useRecordHistory(historyId ? String(historyId) : null);
  const { run, pending, error } = useOutreachAction();

  function action(operation: () => Promise<number | null>) {
    run(async () => {
      const record = await operation();
      setEditing(null);
      setHistoryId(null);
      onChanged();
      return { events: [opportunity.id], records: [record] };
    });
  }

  const participantPath = (userId: string) => `${path}/participants/${encodeURIComponent(userId)}`;
  const addForm = useForm({
    defaultValues: { member: '' },
    onSubmit: ({ value, formApi }) =>
      action(async () => {
        await writeOutreach(participantPath(value.member), 'POST', { registered: true });
        formApi.reset();
        return null;
      }),
  });
  function approve(participant: OutreachParticipant, value: CreditValues) {
    action(async () => {
      const credit = await writeOutreach<{ attendanceId: number }>(
        `${participantPath(participant.userId)}/credit`,
        participant.attendanceId ? 'PATCH' : 'POST',
        {
          checkedInAt: teamTimeToIso(
            value.start,
            timeZone,
            participant.checkedInAt ?? opportunity.startsAt,
          ),
          checkedOutAt: teamTimeToIso(
            value.end,
            timeZone,
            participant.checkedOutAt ?? opportunity.endsAt,
          ),
          reason: value.reason,
        },
      );
      return credit.attendanceId;
    });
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
      {rows.error && (
        <p role="alert">
          {rows.error.message}{' '}
          <Button onClick={() => void rows.refetch()}>Retry participants</Button>
        </p>
      )}
      {rows.isPending && <p role="status">Loading participants…</p>}
      {participants && (
        <>
          <Button type="button" variant="outline" onClick={exportReport}>
            Export participation CSV
          </Button>
          {canChange && picker.error && (
            <p role="alert">
              {picker.error.message}{' '}
              <Button onClick={() => void picker.refetch()}>Retry eligible students</Button>
            </p>
          )}
          {canChange && picker.data && !picker.isError && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={submitForm(addForm)}>
              <addForm.Field name="member">
                {(input) => (
                  <label className="grid w-full gap-2 text-sm font-medium sm:w-auto">
                    Add eligible student
                    <select
                      {...stringField(input)}
                      required
                      className="h-10 rounded-lg border border-input bg-background px-3"
                    >
                      <option value="">Choose student</option>
                      {picker.data
                        ?.filter(
                          (person) =>
                            !participants.some(
                              (row) => row.userId === person.id && !row.withdrawnAt,
                            ),
                        )
                        .map((person) => (
                          <option key={person.id} value={person.id}>
                            {person.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </addForm.Field>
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
                          aria-expanded={historyId === person.attendanceId}
                          onClick={() =>
                            setHistoryId(
                              historyId === person.attendanceId ? null : person.attendanceId,
                            )
                          }
                        >
                          Credit history
                        </Button>
                      )}
                    </div>
                  </div>
                  {editing === person.userId && (
                    <CreditForm
                      person={person}
                      opportunity={opportunity}
                      pending={pending}
                      close={() => setEditing(null)}
                      approve={approve}
                    />
                  )}
                  {historyId !== null &&
                    historyId === person.attendanceId &&
                    (history.isPending ? (
                      <p role="status">Loading credit history…</p>
                    ) : history.isError ? (
                      <p role="alert">
                        {history.error.message}{' '}
                        <Button onClick={() => void history.refetch()}>Retry history</Button>
                      </p>
                    ) : (
                      <ol aria-label="Credit audit history" className="space-y-2 text-sm">
                        {history.data.map((entry) => (
                          <li key={entry.id}>
                            {entry.reason} · {entry.actorName ?? 'Former member'} ·{' '}
                            {formatOutreachDate(entry.createdAt, teamZone)}
                            {entry.before?.checkedOutAt && (
                              <p>
                                Previous time:{' '}
                                {formatOutreachDate(entry.before.checkedInAt, teamZone)} –{' '}
                                {formatOutreachDate(entry.before.checkedOutAt, teamZone)}{' '}
                                {zoneLabel}
                              </p>
                            )}
                            {entry.after?.checkedOutAt && (
                              <p>
                                Approved time:{' '}
                                {formatOutreachDate(entry.after.checkedInAt, teamZone)} –{' '}
                                {formatOutreachDate(entry.after.checkedOutAt, teamZone)} {zoneLabel}
                              </p>
                            )}
                          </li>
                        ))}
                      </ol>
                    ))}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

type CreditValues = { start: string; end: string; reason: string };

function CreditForm({
  person,
  opportunity,
  pending,
  close,
  approve,
}: {
  person: OutreachParticipant;
  opportunity: OutreachOpportunity;
  pending: boolean;
  close: () => void;
  approve: (person: OutreachParticipant, value: CreditValues) => void;
}) {
  const { teamZone } = useTeamTimeZone();
  const form = useForm({
    defaultValues: {
      start: toLocalDateTimeInput(
        person.checkedInAt ?? opportunity.startsAt,
        23,
        opportunity.timeZone ?? teamZone,
      ),
      end: toLocalDateTimeInput(
        person.checkedOutAt ?? opportunity.endsAt,
        23,
        opportunity.timeZone ?? teamZone,
      ),
      reason: '',
    },
    onSubmit: ({ value }) => approve(person, value),
  });
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={submitForm(form)}>
      {(['start', 'end'] as const).map((name) => (
        <form.Field key={name} name={name}>
          {(input) => (
            <CreditTime
              label={`Actual ${name}${opportunity.timeZone ? ` (${opportunity.timeZone})` : ''}`}
              className="grid min-w-0 gap-2 text-sm"
              {...stringField(input)}
            />
          )}
        </form.Field>
      ))}
      <label htmlFor="credit-reason" className="grid gap-2 text-sm sm:col-span-2">
        Reason
        <form.Field name="reason">
          {(input) => <Input id="credit-reason" {...stringField(input)} required maxLength={500} />}
        </form.Field>
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          Save credit
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

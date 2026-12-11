'use client';

import { ClipboardList, Download, History, Pencil, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, Fragment, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { DatePicker } from '@/components/ui/date-picker';
import { DateTimePicker, isCompleteLocalDateTime } from '@/components/ui/date-time-picker';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { createAttendanceCsv } from '@/lib/attendance-export';
import type {
  AttendanceHistoryEntry,
  AttendanceRecord,
  AttendanceRecordSearch,
  AttendanceRecordSnapshot,
  AttendanceStatus,
} from '@/lib/attendance-records';
import { downloadCsv } from '@/lib/csv';
import type { TeamEvent } from '@/lib/events';

export type AttendanceMember = { userId: string; name: string };

type MentorStatus = Exclude<AttendanceStatus, 'normal'>;

type RecordForm = {
  userId: string;
  eventId: string;
  checkedInAt: string;
  checkedOutAt: string;
  category: AttendanceRecord['category'];
  status: MentorStatus | '';
  reason: string;
};

const statusLabels: Record<AttendanceStatus, string> = {
  normal: 'Signed in',
  manual: 'Added by mentor',
  excused: 'Excused',
};

const categoryLabels: Record<AttendanceRecord['category'], string> = {
  meeting: 'Meeting',
  outreach: 'Outreach',
};

const fieldLabels: Record<keyof AttendanceRecordSnapshot, string> = {
  userId: 'Member',
  checkedInAt: 'Start',
  checkedOutAt: 'End',
  category: 'Category',
  eventId: 'Event',
  status: 'Status',
};

const recordDate = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'America/New_York',
});
const recordTime = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/New_York',
});
const historyDate = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/New_York',
});

function localDateTime(value: string) {
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function emptyForm(): RecordForm {
  return {
    userId: '',
    eventId: '',
    checkedInAt: '',
    checkedOutAt: '',
    category: 'meeting',
    status: 'excused',
    reason: '',
  };
}

function formFor(record: AttendanceRecord): RecordForm {
  return {
    userId: record.userId ?? '',
    eventId: record.eventId === null ? '' : String(record.eventId),
    checkedInAt: localDateTime(record.checkedInAt),
    checkedOutAt: record.checkedOutAt ? localDateTime(record.checkedOutAt) : '',
    category: record.category,
    status: record.status === 'normal' ? '' : record.status,
    reason: '',
  };
}

async function errorMessage(response: Response, fallback: string) {
  const result = await response.json().catch(() => ({}));
  return typeof result.message === 'string' ? result.message : fallback;
}

function StatusBadge({ status }: { status: AttendanceStatus }) {
  if (status === 'normal') return <span className="text-muted-foreground">Signed in</span>;
  return (
    <Badge variant={status === 'excused' ? 'secondary' : 'outline'}>{statusLabels[status]}</Badge>
  );
}

function HistoryPanel({
  entries,
  members,
  events,
}: {
  entries: AttendanceHistoryEntry[];
  members: AttendanceMember[];
  events: TeamEvent[];
}) {
  function describe(field: keyof AttendanceRecordSnapshot, value: unknown) {
    if (value === null || value === undefined) return '—';
    if (field === 'checkedInAt' || field === 'checkedOutAt') {
      return historyDate.format(new Date(String(value)));
    }
    if (field === 'status') return statusLabels[value as AttendanceStatus] ?? String(value);
    if (field === 'category') return categoryLabels[value as AttendanceRecord['category']];
    if (field === 'eventId') {
      return events.find((event) => event.id === value)?.name ?? `Event #${value}`;
    }
    if (field === 'userId') return members.find((member) => member.userId === value)?.name ?? '—';
    return String(value);
  }

  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No changes have been made to this record.</p>
    );
  }

  const actionLabels: Record<AttendanceHistoryEntry['action'], string> = {
    record_created: 'Added',
    record_updated: 'Edited',
    mentor_signed_in: 'Signed in by mentor',
    mentor_signed_out: 'Signed out by mentor',
    stale_session_credited: 'Credited forgotten sign-out',
  };

  return (
    <ol className="space-y-3">
      {entries.map((entry) => {
        const fields = (Object.keys(fieldLabels) as (keyof AttendanceRecordSnapshot)[]).filter(
          (field) => entry.before !== null && entry.before?.[field] !== entry.after?.[field],
        );
        return (
          <li key={entry.id} className="space-y-1 text-sm">
            <p>
              <span className="font-medium">{actionLabels[entry.action] ?? 'Changed'}</span> by{' '}
              {entry.actorName ?? 'an unknown user'} ·{' '}
              <time dateTime={entry.createdAt}>
                {historyDate.format(new Date(entry.createdAt))}
              </time>
            </p>
            <p className="text-muted-foreground">Reason: {entry.reason}</p>
            {fields.length > 0 && (
              <ul className="text-xs text-muted-foreground">
                {fields.map((field) => (
                  <li key={field}>
                    {fieldLabels[field]}: {describe(field, entry.before?.[field])} →{' '}
                    {describe(field, entry.after?.[field])}
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function AttendanceManager({
  records,
  truncated,
  members,
  events,
  search,
  exportQuery = '',
}: {
  records: AttendanceRecord[];
  truncated: boolean;
  members: AttendanceMember[];
  events: TeamEvent[];
  search: AttendanceRecordSearch;
  exportQuery?: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<AttendanceRecord | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<RecordForm>(emptyForm);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [historyFor, setHistoryFor] = useState<number | null>(null);
  const [history, setHistory] = useState<AttendanceHistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [exportPending, setExportPending] = useState(false);
  const [exportError, setExportError] = useState('');
  const [filterStatus, setFilterStatus] = useState(search.status ?? '');
  const [filterFrom, setFilterFrom] = useState(search.from ?? '');
  const [filterTo, setFilterTo] = useState(search.to ?? '');
  const filtered = Boolean(search.q || search.from || search.to || search.status);

  function updateField<K extends keyof RecordForm>(field: K, value: RecordForm[K]) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function revealForm() {
    setError('');
    setShowForm(true);
    requestAnimationFrame(() => {
      document
        .getElementById('attendance-record-form')
        ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    });
  }

  function startCreate() {
    setEditing(null);
    setForm(emptyForm());
    revealForm();
  }

  function startEdit(record: AttendanceRecord) {
    setEditing(record);
    setForm(formFor(record));
    revealForm();
  }

  function closeForm() {
    setShowForm(false);
    setEditing(null);
    setError('');
  }

  function chooseEvent(eventId: string) {
    const event = events.find((item) => String(item.id) === eventId);
    setForm((current) => ({
      ...current,
      eventId,
      ...(event && !editing
        ? {
            checkedInAt: localDateTime(event.startsAt),
            checkedOutAt: localDateTime(event.endsAt),
            category: event.hourCategory === 'outreach' ? 'outreach' : 'meeting',
          }
        : {}),
    }));
  }

  function changes(record: AttendanceRecord) {
    const original = formFor(record);
    const body: Record<string, unknown> = {};
    if (form.checkedInAt !== original.checkedInAt) {
      body.checkedInAt = new Date(form.checkedInAt).toISOString();
    }
    if (form.checkedOutAt !== original.checkedOutAt) {
      body.checkedOutAt = new Date(form.checkedOutAt).toISOString();
    }
    if (form.category !== original.category) body.category = form.category;
    if (form.eventId !== original.eventId)
      body.eventId = form.eventId ? Number(form.eventId) : null;
    if (form.status && form.status !== original.status) body.status = form.status;
    return body;
  }

  async function saveRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const endRequired = !editing || editing.checkedOutAt !== null;
    if (
      !isCompleteLocalDateTime(form.checkedInAt) ||
      ((endRequired || form.checkedOutAt) && !isCompleteLocalDateTime(form.checkedOutAt))
    ) {
      setError('Choose a date and time for the start and any recorded end.');
      return;
    }
    let body: Record<string, unknown>;
    if (editing) {
      body = changes(editing);
      if (Object.keys(body).length === 0) {
        setError('Change at least one field before saving.');
        return;
      }
      body.reason = form.reason;
    } else {
      body = {
        userId: form.userId,
        eventId: form.eventId ? Number(form.eventId) : null,
        checkedInAt: new Date(form.checkedInAt).toISOString(),
        checkedOutAt: new Date(form.checkedOutAt).toISOString(),
        category: form.category,
        status: form.status,
        reason: form.reason,
      };
    }

    setPending(true);
    try {
      const response = await fetch(
        editing ? `/api/attendance/records/${editing.id}` : '/api/attendance/records',
        {
          method: editing ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) {
        setError(await errorMessage(response, 'The record could not be saved.'));
        return;
      }
      if (editing && historyFor === editing.id) setHistoryFor(null);
      closeForm();
      router.refresh();
    } catch {
      setError('The record could not be saved. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  // Fetch the full matching report rather than exporting the limited table.
  async function exportAttendance() {
    if (exportPending) return;
    setExportPending(true);
    setExportError('');

    try {
      const query = exportQuery ? `?${exportQuery}` : '';
      const response = await fetch(`/api/attendance/records/export${query}`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        setExportError(await errorMessage(response, 'Attendance could not be exported.'));
        return;
      }

      const exportRecords = (await response.json()) as AttendanceRecord[];
      downloadCsv('attendance-records.csv', createAttendanceCsv(exportRecords));
    } catch {
      setExportError('Attendance could not be exported. Check your connection and try again.');
    } finally {
      setExportPending(false);
    }
  }

  async function toggleHistory(record: AttendanceRecord) {
    if (historyFor === record.id) {
      setHistoryFor(null);
      return;
    }
    setHistoryFor(record.id);
    setHistory(null);
    setHistoryError('');
    try {
      const response = await fetch(`/api/attendance/records/${record.id}/history`);
      if (!response.ok) {
        setHistoryError(await errorMessage(response, 'History could not be loaded.'));
        return;
      }
      setHistory((await response.json()) as AttendanceHistoryEntry[]);
    } catch {
      setHistoryError('History could not be loaded. Check your connection and try again.');
    }
  }

  return (
    <div className="mt-8 space-y-6">
      <form
        method="get"
        action="/attendance"
        aria-label="Filter attendance records"
        className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto] xl:items-end"
      >
        <div className="space-y-2">
          <Label htmlFor="attendance-search">Member</Label>
          <Input
            id="attendance-search"
            name="q"
            type="search"
            placeholder="Search by name"
            defaultValue={search.q ?? ''}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="attendance-from">From</Label>
          <DatePicker
            id="attendance-from"
            label="From"
            name="from"
            value={filterFrom}
            onValueChange={setFilterFrom}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="attendance-to">To</Label>
          <DatePicker
            id="attendance-to"
            label="To"
            name="to"
            value={filterTo}
            onValueChange={setFilterTo}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="attendance-status">Status</Label>
          <Select
            value={filterStatus || 'all'}
            onValueChange={(value) => setFilterStatus(value === 'all' ? '' : value)}
          >
            <SelectTrigger id="attendance-status" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All records</SelectItem>
              <SelectItem value="normal">Signed in</SelectItem>
              <SelectItem value="manual">Added by mentor</SelectItem>
              <SelectItem value="excused">Excused</SelectItem>
            </SelectContent>
          </Select>
          <input type="hidden" name="status" value={filterStatus} />
        </div>
        <div className="flex gap-2">
          <Button type="submit" variant="outline">
            <Search aria-hidden="true" /> Search
          </Button>
          {filtered && (
            <Button asChild variant="ghost">
              <a href="/attendance">Clear</a>
            </Button>
          )}
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Every change needs a reason and is kept in the record&apos;s history.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={exportPending}
            onClick={() => void exportAttendance()}
          >
            <Download aria-hidden="true" />
            {exportPending ? 'Exporting…' : 'Export attendance CSV'}
          </Button>
          <Button onClick={startCreate} disabled={pending || members.length === 0}>
            <Plus aria-hidden="true" /> Add record
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        CSV exports include all matching records for the applied search filters, up to 10,000. Apply
        your filters with Search before exporting.
      </p>
      {exportError && (
        <Alert variant="destructive">
          <AlertDescription>{exportError}</AlertDescription>
        </Alert>
      )}

      {showForm && (
        <Card id="attendance-record-form" className="scroll-mt-6">
          <CardHeader>
            <CardTitle>
              {editing ? `Edit ${editing.memberName ?? 'record'}` : 'Add an attendance record'}
            </CardTitle>
            <CardDescription>
              {editing
                ? 'Times are entered in your local time. The reason is saved to the record history.'
                : 'Use this for a missed sign-in or an excused absence. Excused time counts toward hours.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="border-t pt-5">
            <form className="grid gap-4 sm:grid-cols-2" onSubmit={saveRecord}>
              {!editing && (
                <div className="space-y-2">
                  <Label htmlFor="record-member">Member</Label>
                  <Combobox
                    id="record-member"
                    options={members.map((member) => ({
                      value: member.userId,
                      label: member.name,
                    }))}
                    value={form.userId}
                    onValueChange={(value) => updateField('userId', value)}
                    placeholder="Select a member"
                    searchPlaceholder="Search members…"
                    emptyMessage="No matching members."
                  />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="record-event">Event (optional)</Label>
                <Combobox
                  id="record-event"
                  options={[
                    { value: '__none__', label: 'No event' },
                    ...events
                      .filter((event) => !event.managedOutreach)
                      .map((event) => ({
                        value: String(event.id),
                        label: `${event.name} · ${recordDate.format(new Date(event.startsAt))}`,
                      })),
                  ]}
                  value={form.eventId}
                  onValueChange={(value) => chooseEvent(value === '__none__' ? '' : value)}
                  placeholder="No event"
                  searchPlaceholder="Search events…"
                  emptyMessage="No matching events."
                />
              </div>
              <div className="space-y-2">
                <DateTimePicker
                  id="record-starts-at"
                  label="Start"
                  required={true}
                  value={form.checkedInAt}
                  onValueChange={(value) => updateField('checkedInAt', value)}
                />
              </div>
              <div className="space-y-2">
                <DateTimePicker
                  id="record-ends-at"
                  label="End"
                  required={!editing || editing.checkedOutAt !== null}
                  value={form.checkedOutAt}
                  onValueChange={(value) => updateField('checkedOutAt', value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="record-category">Category</Label>
                <Select
                  value={form.category}
                  onValueChange={(value) =>
                    updateField('category', value as RecordForm['category'])
                  }
                >
                  <SelectTrigger id="record-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="meeting">Meeting</SelectItem>
                    <SelectItem value="outreach">Outreach</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="record-status">Record status</Label>
                <Select
                  value={form.status || 'unchanged'}
                  onValueChange={(value) =>
                    updateField('status', value === 'unchanged' ? '' : (value as MentorStatus))
                  }
                >
                  <SelectTrigger id="record-status" aria-label="Record status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {editing?.status === 'normal' && (
                      <SelectItem value="unchanged">Signed in (unchanged)</SelectItem>
                    )}
                    <SelectItem value="manual">Added by mentor</SelectItem>
                    <SelectItem value="excused">Excused</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="record-reason">Reason</Label>
                <textarea
                  id="record-reason"
                  required
                  maxLength={500}
                  value={form.reason}
                  onChange={(event) => updateField('reason', event.target.value)}
                  placeholder={
                    editing ? 'e.g. Forgot to sign out' : 'e.g. Excused for a school band concert'
                  }
                  className="min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                />
              </div>
              {error && (
                <Alert variant="destructive" className="sm:col-span-2">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" disabled={pending}>
                  {pending ? 'Saving…' : editing ? 'Save changes' : 'Add record'}
                </Button>
                <Button type="button" variant="outline" disabled={pending} onClick={closeForm}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {records.length === 0 ? (
        <Empty className="min-h-64 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ClipboardList aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No attendance records</EmptyTitle>
            <EmptyDescription>
              {filtered
                ? 'No records match these filters.'
                : 'Records will appear here when members sign in.'}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <section aria-labelledby="attendance-records-heading" className="space-y-3">
          <h2 id="attendance-records-heading" className="text-lg font-medium">
            Records
          </h2>
          {truncated && (
            <p className="text-sm text-muted-foreground">
              Showing the 200 most recent matches. Narrow the dates or search to see older records.
            </p>
          )}
          <div className="relative overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[46rem] text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Member
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Date
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Time
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Hours
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => {
                  const checkedInAt = new Date(record.checkedInAt);
                  return (
                    <Fragment key={record.id}>
                      <tr className="border-b last:border-b-0">
                        <td className="px-3 py-2.5">
                          <p className="font-medium">{record.memberName ?? 'Unknown member'}</p>
                          <p className="text-xs text-muted-foreground">
                            {categoryLabels[record.category]}
                            {record.eventName ? ` · ${record.eventName}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <time dateTime={record.checkedInAt}>
                            {recordDate.format(checkedInAt)}
                          </time>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {recordTime.format(checkedInAt)} –{' '}
                          {record.checkedOutAt ? (
                            recordTime.format(new Date(record.checkedOutAt))
                          ) : (
                            <span className="text-muted-foreground">no sign-out</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {record.hours.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={record.status} />
                            {record.edited && <Badge variant="outline">Edited</Badge>}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex justify-end gap-1">
                            {events.some(
                              (event) => event.id === record.eventId && event.managedOutreach,
                            ) ? (
                              <Link
                                href="/outreach"
                                className="self-center text-xs font-medium text-primary underline"
                              >
                                Outreach
                              </Link>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={pending}
                                onClick={() => startEdit(record)}
                                aria-label={`Edit record for ${record.memberName ?? 'member'}`}
                              >
                                <Pencil aria-hidden="true" /> Edit
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-expanded={historyFor === record.id}
                              onClick={() => void toggleHistory(record)}
                              aria-label={`History for ${record.memberName ?? 'member'}`}
                            >
                              <History aria-hidden="true" /> History
                            </Button>
                          </div>
                        </td>
                      </tr>
                      {historyFor === record.id && (
                        <tr className="border-b bg-muted/20 last:border-b-0">
                          <td colSpan={6} className="px-3 py-3">
                            {historyError ? (
                              <p className="text-sm text-destructive">{historyError}</p>
                            ) : history === null ? (
                              <p className="text-sm text-muted-foreground">Loading history…</p>
                            ) : (
                              <HistoryPanel entries={history} members={members} events={events} />
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

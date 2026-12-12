'use client';

import { useForm, useStore } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Download, History, Pencil, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, type ReactNode, Suspense, use, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { DatePicker } from '@/components/ui/date-picker';
import { DateTimePicker } from '@/components/ui/date-time-picker';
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
import type { AttendanceEditorOptions } from '@/lib/attendance-editor';
import { createAttendanceCsv } from '@/lib/attendance-export';
import type {
  AttendanceHistoryEntry,
  AttendanceRecord,
  AttendanceRecordSearch,
  AttendanceRecordSnapshot,
  AttendanceStatus,
} from '@/lib/attendance-records';
import { downloadCsv } from '@/lib/csv';
import { teamTimeToIso, toLocalDateTimeInput } from '@/lib/dates';
import type { TeamEvent } from '@/lib/events';
import { isCompleteLocalDateTime } from '@/lib/local-date-time';
import { useViewerKey } from '@/lib/queries';
import { recordHistoryKey, useRecordHistory } from '@/lib/record-history';
import { stringField, submitForm } from '@/lib/submit-form';
import { TEAM_TIME_ZONE, zoneName } from '@/lib/team-time-zone';

type EditorOptions = Promise<AttendanceEditorOptions | null>;

function WithEditorOptions({
  options,
  children,
}: {
  options: EditorOptions;
  children: (options: AttendanceEditorOptions | null) => ReactNode;
}) {
  return children(use(options));
}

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
  timeZone: TEAM_TIME_ZONE,
});
const recordTime = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: TEAM_TIME_ZONE,
});
const historyDate = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: TEAM_TIME_ZONE,
});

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
    checkedInAt: toLocalDateTimeInput(record.checkedInAt),
    checkedOutAt: record.checkedOutAt ? toLocalDateTimeInput(record.checkedOutAt) : '',
    category: record.category,
    status: record.status === 'normal' ? '' : record.status,
    reason: '',
  };
}

function recordChanges(record: AttendanceRecord, form: RecordForm) {
  const original = formFor(record);
  const body: Record<string, unknown> = {};
  if (form.checkedInAt !== original.checkedInAt) {
    body.checkedInAt = teamTimeToIso(form.checkedInAt);
  }
  if (form.checkedOutAt !== original.checkedOutAt) {
    body.checkedOutAt = teamTimeToIso(form.checkedOutAt);
  }
  if (form.category !== original.category) body.category = form.category;
  if (form.eventId !== original.eventId) body.eventId = form.eventId ? Number(form.eventId) : null;
  if (form.status && form.status !== original.status) body.status = form.status;
  return body;
}

function prepareRecord(
  form: RecordForm,
  editing: AttendanceRecord | null,
): { body: Record<string, unknown> } | { error: string } {
  const endRequired = !editing || editing.checkedOutAt !== null;
  if (
    !isCompleteLocalDateTime(form.checkedInAt) ||
    ((endRequired || form.checkedOutAt) && !isCompleteLocalDateTime(form.checkedOutAt))
  ) {
    return { error: 'Choose a date and time for the start and any recorded end.' };
  }

  try {
    if (editing) {
      const body = recordChanges(editing, form);
      if (Object.keys(body).length === 0) {
        return { error: 'Change at least one field before saving.' };
      }
      return { body: { ...body, reason: form.reason } };
    }

    return {
      body: {
        userId: form.userId,
        eventId: form.eventId ? Number(form.eventId) : null,
        checkedInAt: teamTimeToIso(form.checkedInAt),
        checkedOutAt: teamTimeToIso(form.checkedOutAt),
        category: form.category,
        status: form.status,
        reason: form.reason,
      },
    };
  } catch {
    return { error: `Choose a valid start and end time in ${zoneName}.` };
  }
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
  members: AttendanceEditorOptions['members'];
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

function AttendanceFilters({
  search,
  filtered,
}: {
  search: AttendanceRecordSearch;
  filtered: boolean;
}) {
  const filterElement = useRef<HTMLFormElement>(null);
  const filters = useForm({
    defaultValues: {
      q: search.q ?? '',
      from: search.from ?? '',
      to: search.to ?? '',
      status: search.status ?? '',
    },
    onSubmit: () => filterElement.current?.submit(),
  });

  return (
    <form
      ref={filterElement}
      onSubmit={submitForm(filters)}
      method="get"
      action="/attendance"
      aria-label="Filter attendance records"
      className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto] xl:items-end"
    >
      <div className="space-y-2">
        <Label htmlFor="attendance-search">Member</Label>
        <filters.Field name="q">
          {(field) => (
            <Input
              id="attendance-search"
              {...stringField(field)}
              type="search"
              placeholder="Search by name"
            />
          )}
        </filters.Field>
      </div>
      <filters.Field name="from">
        {(field) => (
          <div className="space-y-2">
            <Label htmlFor="attendance-from">From</Label>
            <DatePicker
              id="attendance-from"
              label="From"
              name={field.name}
              value={field.state.value}
              onValueChange={field.handleChange}
            />
          </div>
        )}
      </filters.Field>
      <filters.Field name="to">
        {(field) => (
          <div className="space-y-2">
            <Label htmlFor="attendance-to">To</Label>
            <DatePicker
              id="attendance-to"
              label="To"
              name={field.name}
              value={field.state.value}
              onValueChange={field.handleChange}
            />
          </div>
        )}
      </filters.Field>
      <filters.Field name="status">
        {(field) => (
          <div className="space-y-2">
            <Label htmlFor="attendance-status">Status</Label>
            <Select
              value={field.state.value || 'all'}
              onValueChange={(value) => field.handleChange(value === 'all' ? '' : value)}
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
            <input type="hidden" name={field.name} value={field.state.value} />
          </div>
        )}
      </filters.Field>
      <div className="flex gap-2">
        <Button type="submit" variant="outline">
          <Search aria-hidden="true" /> Search
        </Button>
        {filtered && (
          <Button asChild variant="ghost">
            <Link href="/attendance" prefetch={false}>
              Clear
            </Link>
          </Button>
        )}
      </div>
    </form>
  );
}

function AttendanceActions({
  editorOptions,
  exportQuery,
  pending,
  onCreate,
}: {
  editorOptions: EditorOptions;
  exportQuery: string;
  pending: boolean;
  onCreate: () => void;
}) {
  const router = useRouter();
  const download = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async () => {
      const query = exportQuery ? `?${exportQuery}` : '';
      const response = await fetch(`/api/attendance/records/export${query}`, {
        cache: 'no-store',
      }).catch(() => {
        throw new Error('Attendance could not be exported. Check your connection and try again.');
      });
      if (!response.ok)
        throw new Error(await errorMessage(response, 'Attendance could not be exported.'));
      const exportRecords = (await response.json()) as AttendanceRecord[];
      downloadCsv('attendance-records.csv', createAttendanceCsv(exportRecords));
    },
  });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Every change needs a reason and is kept in the record&apos;s history.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={download.isPending}
            onClick={() => download.mutate()}
          >
            <Download aria-hidden="true" />
            {download.isPending ? 'Exporting…' : 'Export attendance CSV'}
          </Button>
          <Suspense fallback={<span role="status">Loading editor options…</span>}>
            <WithEditorOptions options={editorOptions}>
              {(options) =>
                options ? (
                  <Button onClick={onCreate} disabled={pending || options.members.length === 0}>
                    <Plus aria-hidden="true" /> Add record
                  </Button>
                ) : (
                  <span role="alert">
                    Editor options unavailable.{' '}
                    <Button variant="link" onClick={() => router.refresh()}>
                      Retry
                    </Button>
                  </span>
                )
              }
            </WithEditorOptions>
          </Suspense>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        CSV exports include all matching records for the applied search filters, up to 10,000. Apply
        your filters with Search before exporting.
      </p>
      {download.error && (
        <Alert variant="destructive">
          <AlertDescription>{download.error.message}</AlertDescription>
        </Alert>
      )}
    </>
  );
}

function AttendanceRecords({
  records,
  truncated,
  filtered,
  editorOptions,
  pending,
  onEdit,
  historyFor,
  history,
  onSelectHistory,
}: {
  records: AttendanceRecord[];
  truncated: boolean;
  filtered: boolean;
  editorOptions: EditorOptions;
  pending: boolean;
  onEdit: (record: AttendanceRecord) => void;
  historyFor: number | null;
  history: ReturnType<typeof useRecordHistory>;
  onSelectHistory: (recordId: number | null) => void;
}) {
  return records.length === 0 ? (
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
                      <time dateTime={record.checkedInAt}>{recordDate.format(checkedInAt)}</time>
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
                        <Suspense>
                          <WithEditorOptions options={editorOptions}>
                            {(options) =>
                              options &&
                              (options.events.some(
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
                                  onClick={() => onEdit(record)}
                                  aria-label={`Edit record for ${record.memberName ?? 'member'}`}
                                >
                                  <Pencil aria-hidden="true" /> Edit
                                </Button>
                              ))
                            }
                          </WithEditorOptions>
                        </Suspense>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-expanded={historyFor === record.id}
                          onClick={() =>
                            onSelectHistory(historyFor === record.id ? null : record.id)
                          }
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
                        {history.error ? (
                          <p className="text-sm text-destructive">{history.error.message}</p>
                        ) : !history.data ? (
                          <p className="text-sm text-muted-foreground">Loading history…</p>
                        ) : (
                          <Suspense fallback={<p>Loading history…</p>}>
                            <WithEditorOptions options={editorOptions}>
                              {(options) => (
                                <HistoryPanel
                                  entries={history.data}
                                  members={options?.members ?? []}
                                  events={options?.events ?? []}
                                />
                              )}
                            </WithEditorOptions>
                          </Suspense>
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
  );
}

export function AttendanceManager({
  records,
  truncated,
  editorOptions,
  search,
  exportQuery = '',
}: {
  records: AttendanceRecord[];
  truncated: boolean;
  editorOptions: EditorOptions;
  search: AttendanceRecordSearch;
  exportQuery?: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<AttendanceRecord | null>(null);
  const [showForm, setShowForm] = useState(false);
  const editor = useForm({
    defaultValues: editing ? formFor(editing) : emptyForm(),
    onSubmit: ({ value }) => saveRecord(value),
  });
  const form = useStore(editor.store, (state) => state.values);
  const client = useQueryClient();
  const viewer = useViewerKey();
  const [error, setError] = useState('');
  const [historyFor, setHistoryFor] = useState<number | null>(null);
  const history = useRecordHistory(historyFor === null ? null : String(historyFor));
  const filtered = Boolean(search.q || search.from || search.to || search.status);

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
    editor.reset(emptyForm());
    revealForm();
  }

  function startEdit(record: AttendanceRecord) {
    setEditing(record);
    editor.reset(formFor(record));
    revealForm();
  }

  function closeForm() {
    setShowForm(false);
    setEditing(null);
    setError('');
  }

  function chooseEvent(eventId: string, events: TeamEvent[]) {
    const event = events.find((item) => String(item.id) === eventId);
    editor.setFieldValue('eventId', eventId);
    if (event && !editing) {
      editor.setFieldValue('checkedInAt', toLocalDateTimeInput(event.startsAt));
      editor.setFieldValue('checkedOutAt', toLocalDateTimeInput(event.endsAt));
      editor.setFieldValue('category', event.hourCategory === 'outreach' ? 'outreach' : 'meeting');
    }
  }

  function saveRecord(form: RecordForm) {
    if (pending) return;
    const result = prepareRecord(form, editing);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setError('');
    save.mutate(result.body);
  }

  const save = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (body: Record<string, unknown>) => {
      const response = await fetch(
        editing ? `/api/attendance/records/${editing.id}` : '/api/attendance/records',
        {
          method: editing ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      ).catch(() => {
        throw new Error('The record could not be saved. Check your connection and try again.');
      });
      if (!response.ok)
        throw new Error(await errorMessage(response, 'The record could not be saved.'));
      return editing?.id;
    },
    onError: (error) => setError(error.message),
    onSuccess: (id) => {
      if (id !== undefined) {
        setHistoryFor((selected) => (selected === id ? null : selected));
        void client.invalidateQueries({
          queryKey: recordHistoryKey(viewer, String(id)),
          refetchType: 'none',
        });
      }
      closeForm();
      router.refresh();
    },
  });
  const pending = save.isPending;

  return (
    <div className="mt-8 space-y-6">
      <AttendanceFilters search={search} filtered={filtered} />
      <AttendanceActions
        editorOptions={editorOptions}
        exportQuery={exportQuery}
        pending={pending}
        onCreate={startCreate}
      />

      {showForm && (
        <Suspense>
          <WithEditorOptions options={editorOptions}>
            {(options) =>
              options && (
                <Card id="attendance-record-form" className="scroll-mt-6">
                  <CardHeader>
                    <CardTitle>
                      {editing
                        ? `Edit ${editing.memberName ?? 'record'}`
                        : 'Add an attendance record'}
                    </CardTitle>
                    <CardDescription>
                      {editing
                        ? `Enter times in ${zoneName}. The reason is saved to the record history.`
                        : `Enter times in ${zoneName}. Excused time counts toward hours.`}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="border-t pt-5">
                    <form className="grid gap-4 sm:grid-cols-2" onSubmit={submitForm(editor)}>
                      {!editing && (
                        <div className="space-y-2">
                          <Label htmlFor="record-member">Member</Label>
                          <Combobox
                            id="record-member"
                            options={options.members.map((member) => ({
                              value: member.userId,
                              label: member.name,
                            }))}
                            value={form.userId}
                            onValueChange={(value) => editor.setFieldValue('userId', value)}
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
                            ...options.events
                              .filter((event) => !event.managedOutreach)
                              .map((event) => ({
                                value: String(event.id),
                                label: `${event.name} · ${recordDate.format(new Date(event.startsAt))}`,
                              })),
                          ]}
                          value={form.eventId}
                          onValueChange={(value) =>
                            chooseEvent(value === '__none__' ? '' : value, options.events)
                          }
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
                          onValueChange={(value) => editor.setFieldValue('checkedInAt', value)}
                        />
                      </div>
                      <div className="space-y-2">
                        <DateTimePicker
                          id="record-ends-at"
                          label="End"
                          required={!editing || editing.checkedOutAt !== null}
                          value={form.checkedOutAt}
                          onValueChange={(value) => editor.setFieldValue('checkedOutAt', value)}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="record-category">Category</Label>
                        <Select
                          value={form.category}
                          onValueChange={(value) =>
                            editor.setFieldValue('category', value as RecordForm['category'])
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
                            editor.setFieldValue(
                              'status',
                              value === 'unchanged' ? '' : (value as MentorStatus),
                            )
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
                        <editor.Field name="reason">
                          {(field) => (
                            <textarea
                              id="record-reason"
                              required
                              maxLength={500}
                              {...stringField(field)}
                              placeholder={
                                editing
                                  ? 'e.g. Forgot to sign out'
                                  : 'e.g. Excused for a school band concert'
                              }
                              className="min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                            />
                          )}
                        </editor.Field>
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
                        <Button
                          type="button"
                          variant="outline"
                          disabled={pending}
                          onClick={closeForm}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              )
            }
          </WithEditorOptions>
        </Suspense>
      )}

      <AttendanceRecords
        records={records}
        truncated={truncated}
        filtered={filtered}
        editorOptions={editorOptions}
        pending={pending}
        onEdit={startEdit}
        historyFor={historyFor}
        history={history}
        onSelectHistory={setHistoryFor}
      />
    </div>
  );
}

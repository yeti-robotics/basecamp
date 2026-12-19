'use client';

import { useForm, useStore } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ClipboardList,
  Download,
  Ellipsis,
  History,
  Pencil,
  Plus,
  Radio,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DropdownMenu, Tooltip } from 'radix-ui';
import { Fragment, type ReactNode, Suspense, use, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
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
import { useHydrated } from '@/hooks/use-hydrated';
import type { AttendanceEditorOptions } from '@/lib/attendance-editor';
import { createAttendanceCsv } from '@/lib/attendance-export';
import { durationParts } from '@/lib/attendance-format';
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
import { dateFormatterByZone } from '@/lib/team-time-zone';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';
import { AttendanceDateRange } from './AttendanceDateRange';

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

const statusLabels: Record<AttendanceStatus, string> = {
  normal: 'Sign-in',
  manual: 'Added by mentor',
  excused: 'Excused',
};

const categoryLabels: Record<AttendanceRecord['category'], string> = {
  meeting: 'Meeting',
  outreach: 'Outreach',
};

async function errorMessage(response: Response, fallback: string) {
  const result = await response.json().catch(() => ({}));
  return typeof result.message === 'string' ? result.message : fallback;
}

const recordTypes = { all: 'All record types', ...statusLabels };
const sessions = { all: 'All sessions', active: 'Signed in', missing: 'Missing sign-out' };

function FilterSelect({
  label,
  name,
  options,
  initial,
}: {
  label: string;
  name: 'status' | 'session';
  options: Record<string, string>;
  initial?: string;
}) {
  const [value, setValue] = useState(initial && Object.hasOwn(options, initial) ? initial : 'all');
  return (
    <>
      <Select value={value} onValueChange={setValue}>
        <SelectTrigger aria-label={label}>
          <SelectValue>{options[value]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {Object.entries(options).map(([key, text]) => (
            <SelectItem key={key} value={key}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <input type="hidden" name={name} value={value === 'all' ? '' : value} />
    </>
  );
}

function RecordFilters({
  search,
  filtered,
}: {
  search: AttendanceRecordSearch;
  filtered: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const count = [search.from || search.to, search.status, search.session].filter(Boolean).length;
  const [range, setRange] = useState({ from: search.from ?? '', to: search.to ?? '' });
  return (
    <form
      method="get"
      action="/attendance"
      aria-label="Filter attendance records"
      className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[1fr_1fr_minmax(10rem,auto)] xl:grid-cols-[minmax(10rem,1fr)_15rem_11rem_11rem_auto]"
    >
      <div className="relative min-w-0 sm:col-span-2 xl:col-span-1">
        <Button
          type="submit"
          aria-label="Search members"
          size="icon"
          variant="ghost"
          className="absolute top-0 left-0 size-10 text-muted-foreground sm:hidden"
        >
          <Search aria-hidden="true" />
        </Button>
        <Input
          className="max-sm:h-10 max-sm:pl-10"
          aria-label="Member"
          name="q"
          defaultValue={search.q}
          type="search"
          placeholder="Search members…"
        />
      </div>
      <Button
        variant="outline"
        className="h-10 sm:hidden"
        type="button"
        aria-expanded={expanded}
        aria-controls="attendance-filters"
        onClick={() => setExpanded(!expanded)}
      >
        <SlidersHorizontal aria-hidden="true" /> Filters {count > 0 && <span>({count})</span>}
      </Button>
      <div
        id="attendance-filters"
        className={expanded ? 'col-span-2 grid gap-2 sm:contents' : 'hidden sm:contents'}
      >
        <div className="min-w-0">
          <AttendanceDateRange {...range} onChange={(from, to) => setRange({ from, to })} />
        </div>
        <FilterSelect
          label="Record type"
          name="status"
          options={recordTypes}
          initial={search.status}
        />
        <FilterSelect label="Session" name="session" options={sessions} initial={search.session} />
        <div className="flex gap-2">
          <Button className="flex-1" variant="outline" type="submit">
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
      </div>
    </form>
  );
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

function formFor(record: AttendanceRecord, teamZone: string): RecordForm {
  return {
    userId: record.userId ?? '',
    eventId: record.eventId === null ? '' : String(record.eventId),
    checkedInAt: toLocalDateTimeInput(record.checkedInAt, 16, teamZone),
    checkedOutAt: record.checkedOutAt
      ? toLocalDateTimeInput(record.checkedOutAt, 16, teamZone)
      : '',
    category: record.category,
    status: record.status === 'normal' ? '' : record.status,
    reason: '',
  };
}

function useRecordEditor(
  editing: AttendanceRecord | null,
  closeForm: () => void,
  setHistoryFor: React.Dispatch<React.SetStateAction<number | null>>,
) {
  const { teamZone, zoneName } = useTeamTimeZone();
  const router = useRouter();
  const editor = useForm({
    defaultValues: editing ? formFor(editing, teamZone) : emptyForm(),
    onSubmit: ({ value }) => saveRecord(value),
  });
  const form = useStore(editor.store, (state) => state.values);
  const client = useQueryClient();
  const viewer = useViewerKey();
  const [error, setError] = useState('');
  function chooseEvent(eventId: string, events: TeamEvent[]) {
    const event = events.find((item) => String(item.id) === eventId);
    editor.setFieldValue('eventId', eventId);
    if (event && !editing) {
      editor.setFieldValue('checkedInAt', toLocalDateTimeInput(event.startsAt, 16, teamZone));
      editor.setFieldValue('checkedOutAt', toLocalDateTimeInput(event.endsAt, 16, teamZone));
      editor.setFieldValue('category', event.hourCategory === 'outreach' ? 'outreach' : 'meeting');
    }
  }

  function changes(record: AttendanceRecord, form: RecordForm) {
    const original = formFor(record, teamZone);
    const body: Record<string, unknown> = {};
    if (form.checkedInAt !== original.checkedInAt) {
      body.checkedInAt = teamTimeToIso(form.checkedInAt, teamZone);
    }
    if (form.checkedOutAt !== original.checkedOutAt) {
      body.checkedOutAt = teamTimeToIso(form.checkedOutAt, teamZone);
    }
    if (form.category !== original.category) body.category = form.category;
    if (form.eventId !== original.eventId)
      body.eventId = form.eventId ? Number(form.eventId) : null;
    if (form.status && form.status !== original.status) body.status = form.status;
    return body;
  }

  function saveRecord(form: RecordForm) {
    if (pending) return;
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
    try {
      if (editing) {
        body = changes(editing, form);
        if (Object.keys(body).length === 0) {
          setError('Change at least one field before saving.');
          return;
        }
        body.reason = form.reason;
      } else {
        body = {
          userId: form.userId,
          eventId: form.eventId ? Number(form.eventId) : null,
          checkedInAt: teamTimeToIso(form.checkedInAt, teamZone),
          checkedOutAt: teamTimeToIso(form.checkedOutAt, teamZone),
          category: form.category,
          status: form.status,
          reason: form.reason,
        };
      }
    } catch {
      setError(`Choose a valid start and end time in ${zoneName}.`);
      return;
    }
    save.mutate(body);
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

  function reset(values: RecordForm) {
    setError('');
    editor.reset(values);
  }
  return { editor, form, pending, error, chooseEvent, reset };
}
function RecordEditor({
  editing,
  options,
  closeForm,
  editor,
  form,
  pending,
  error,
  chooseEvent,
}: Omit<ReturnType<typeof useRecordEditor>, 'reset'> & {
  editing: AttendanceRecord | null;
  options: AttendanceEditorOptions;
  closeForm: () => void;
}) {
  const { teamZone, zoneName } = useTeamTimeZone();
  return (
    <Card id="attendance-record-form" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>
          {editing ? `Edit ${editing.memberName ?? 'record'}` : 'Add an attendance record'}
        </CardTitle>
        <CardDescription>
          {editing
            ? `Enter times in ${zoneName}. The reason is saved to the record history.`
            : `Enter times in ${zoneName}. Excused time counts toward hours. Your reason is saved in the record history.`}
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
                    label: `${event.name} · ${recordDate(teamZone).format(new Date(event.startsAt))}`,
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
            <Label htmlFor="record-status">Record type</Label>
            <Select
              value={form.status || 'unchanged'}
              onValueChange={(value) =>
                editor.setFieldValue('status', value === 'unchanged' ? '' : (value as MentorStatus))
              }
            >
              <SelectTrigger id="record-status" aria-label="Record type for this entry">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {editing?.status === 'normal' && (
                  <SelectItem value="unchanged">Sign-in (unchanged)</SelectItem>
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
                    editing ? 'e.g. Forgot to sign out' : 'e.g. Excused for a school band concert'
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
            <Button type="button" variant="outline" disabled={pending} onClick={closeForm}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
const fieldLabels: Record<keyof AttendanceRecordSnapshot, string> = {
  userId: 'Member',
  checkedInAt: 'Start',
  checkedOutAt: 'End',
  category: 'Category',
  eventId: 'Event',
  status: 'Record type',
};

const recordDate = dateFormatterByZone('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const compactDate = dateFormatterByZone('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const recordTime = dateFormatterByZone('en-US', {
  hour: 'numeric',
  minute: '2-digit',
});
const historyDate = dateFormatterByZone('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function HistoryPanel({
  entries,
  members,
  events,
}: {
  entries: AttendanceHistoryEntry[];
  members: AttendanceEditorOptions['members'];
  events: TeamEvent[];
}) {
  const { teamZone } = useTeamTimeZone();
  function describe(field: keyof AttendanceRecordSnapshot, value: unknown) {
    if (value === null || value === undefined) return '—';
    if (field === 'checkedInAt' || field === 'checkedOutAt') {
      return historyDate(teamZone).format(new Date(String(value)));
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
                {historyDate(teamZone).format(new Date(entry.createdAt))}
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

function duration(record: AttendanceRecord) {
  if (!record.checkedOutAt) return '—';
  // Equal timestamps mark the credit date. Timed visits need the unrounded interval.
  const interval = Date.parse(record.checkedOutAt) - Date.parse(record.checkedInAt);
  const elapsed = interval === 0 && record.hours > 0 ? record.hours * 3_600_000 : interval;
  if (elapsed > 0 && elapsed < 60000) return '<1m';
  const { hours, minutes } = durationParts(elapsed);
  if (!hours) return `${minutes}m`;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

function RecordStatus({ record }: { record: AttendanceRecord }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {record.session === 'active' && (
        <Badge variant="secondary">
          <span className="size-1.5 rounded-full bg-emerald-500" />
          Signed in
        </Badge>
      )}
      {record.session === 'missing' && (
        <Badge variant="outline" className="text-amber-800 dark:text-amber-300">
          Missing sign-out
        </Badge>
      )}
      {record.status !== 'normal' && (
        <Badge variant="secondary">{statusLabels[record.status]}</Badge>
      )}
      {record.edited && <Badge variant="outline">Edited</Badge>}
    </div>
  );
}

const menuItem =
  'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none focus:bg-accent data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:size-4';

type TableProps = {
  records: AttendanceRecord[];
  truncated: boolean;
  editorOptions: EditorOptions;
  historyFor: number | null;
  setHistoryFor: (id: number | null) => void;
  pending: boolean;
  startEdit: (record: AttendanceRecord) => void;
};

function RecordActions({
  record,
  editorOptions,
  pending,
  startEdit,
  historyFor,
  setHistoryFor,
}: Omit<TableProps, 'records' | 'truncated'> & { record: AttendanceRecord }) {
  const expanded = historyFor === record.id;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="@max-[51rem]:size-10"
          aria-label={`Actions for ${record.memberName ?? 'member'}`}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-36 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <Suspense>
            <WithEditorOptions options={editorOptions}>
              {(options) =>
                options &&
                (options.events.some(
                  (event) => event.id === record.eventId && event.managedOutreach,
                ) ? (
                  <DropdownMenu.Item className={menuItem} asChild>
                    <Link href="/outreach">Outreach</Link>
                  </DropdownMenu.Item>
                ) : (
                  <DropdownMenu.Item
                    className={menuItem}
                    disabled={pending}
                    onSelect={() => startEdit(record)}
                  >
                    <Pencil aria-hidden="true" />
                    Edit
                  </DropdownMenu.Item>
                ))
              }
            </WithEditorOptions>
          </Suspense>
          <DropdownMenu.Item
            className={menuItem}
            onSelect={() => setHistoryFor(expanded ? null : record.id)}
          >
            <History aria-hidden="true" />
            {expanded ? 'Hide history' : 'History'}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function RecordsTable({ records, truncated, ...actions }: TableProps) {
  const { teamZone } = useTeamTimeZone();
  const { historyFor, editorOptions } = actions;
  const history = useRecordHistory(historyFor === null ? null : String(historyFor));
  return (
    <section aria-labelledby="attendance-records-heading" className="space-y-3">
      <h2 id="attendance-records-heading" className="sr-only">
        Records
      </h2>
      {truncated && (
        <p className="text-xs text-muted-foreground sm:text-sm">
          Showing the 200 most recent matches.
          <span className="max-sm:hidden"> Narrow the dates or search to see older records.</span>
        </p>
      )}
      <div className="@container overflow-x-auto rounded-xl border">
        <table className="w-full tabular-nums text-sm @max-[51rem]:block">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground @max-[51rem]:sr-only">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                Member
              </th>

              <th scope="col" className="px-3 py-2 font-medium">
                Activity
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Date
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                In
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Out
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Duration
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Status
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="@max-[51rem]:block">
            {records.map((record) => {
              const checkedInAt = new Date(record.checkedInAt);
              return (
                <Fragment key={record.id}>
                  <tr className="border-b last:border-b-0 @max-[51rem]:grid @max-[51rem]:grid-cols-[minmax(0,1fr)_auto_2.5rem] @max-[51rem]:items-center @max-[51rem]:gap-x-1 @max-[51rem]:py-3 @max-[51rem]:pr-1 @max-[51rem]:pl-3 @max-[51rem]:[&>td]:p-0">
                    <td className="px-3 py-2.5 wrap-anywhere @max-[51rem]:col-start-1 @max-[51rem]:row-start-1">
                      <p className="font-medium">{record.memberName ?? 'Unknown member'}</p>
                    </td>
                    <td className="px-3 py-2.5 wrap-anywhere @max-[51rem]:col-start-1 @max-[51rem]:row-start-2 @max-[51rem]:text-[13px] @max-[51rem]:text-muted-foreground">
                      {record.eventName || categoryLabels[record.category]}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap @max-[51rem]:col-span-3 @max-[51rem]:row-start-3 @max-[51rem]:mt-1 @max-[51rem]:text-xs @max-[51rem]:text-muted-foreground">
                      <time dateTime={record.checkedInAt}>
                        <span className="@max-[51rem]:hidden">
                          {recordDate(teamZone).format(checkedInAt)}
                        </span>
                        <span className="@min-[51rem]:hidden">
                          {compactDate(teamZone).format(checkedInAt)} ·{' '}
                          {recordTime(teamZone).format(checkedInAt)}
                          {record.checkedOutAt &&
                            ` – ${recordTime(teamZone).format(new Date(record.checkedOutAt))}`}
                        </span>
                      </time>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap @max-[51rem]:hidden">
                      {recordTime(teamZone).format(checkedInAt)}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap @max-[51rem]:hidden">
                      {record.checkedOutAt
                        ? recordTime(teamZone).format(new Date(record.checkedOutAt))
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap @max-[51rem]:col-start-2 @max-[51rem]:row-start-1 @max-[51rem]:text-[13px] @max-[51rem]:font-medium">
                      <span className={record.checkedOutAt ? undefined : '@max-[51rem]:hidden'}>
                        {duration(record)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 @max-[51rem]:col-start-2 @max-[51rem]:row-start-2 @max-[51rem]:justify-self-end">
                      <RecordStatus record={record} />
                    </td>
                    <td className="px-2 py-1 @max-[51rem]:col-start-3 @max-[51rem]:row-span-2 @max-[51rem]:row-start-1 @min-[51rem]:w-12">
                      <RecordActions record={record} {...actions} />
                    </td>
                  </tr>
                  {historyFor === record.id && (
                    <tr className="border-b bg-muted/20 last:border-b-0 @max-[51rem]:block">
                      <td colSpan={8} className="px-3 py-3 @max-[51rem]:block">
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
  const { teamZone } = useTeamTimeZone();
  const router = useRouter();
  const [editing, setEditing] = useState<AttendanceRecord | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [historyFor, setHistoryFor] = useState<number | null>(null);

  const filtered = Boolean(search.q || search.from || search.to || search.status || search.session);
  const { editor, form, pending, error, chooseEvent, reset } = useRecordEditor(
    editing,
    closeForm,
    setHistoryFor,
  );
  function revealForm() {
    setShowForm(true);
    requestAnimationFrame(() => {
      document
        .getElementById('attendance-record-form')
        ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    });
  }

  function startCreate() {
    setEditing(null);
    reset(emptyForm());
    revealForm();
  }

  function startEdit(record: AttendanceRecord) {
    setEditing(record);
    reset(formFor(record, teamZone));
    revealForm();
  }

  function closeForm() {
    setShowForm(false);
    setEditing(null);
  }

  // The server-rendered button is visible before the download handler is attached.
  const ready = useHydrated();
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
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2 sm:mb-6">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Attendance</h1>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/attendance/present" prefetch={false}>
              <Radio aria-hidden="true" />
              Who’s signed in
            </Link>
          </Button>
          <Tooltip.Provider>
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="max-sm:size-10 max-sm:px-0"
                  aria-label={download.isPending ? 'Exporting…' : 'Export attendance CSV'}
                  disabled={!ready || download.isPending}
                  onClick={() => download.mutate()}
                >
                  <Download aria-hidden="true" />
                  <span className="max-sm:hidden">
                    {download.isPending ? 'Exporting…' : 'Export attendance CSV'}
                  </span>
                </Button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 max-w-64 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md"
                >
                  Exports up to 10,000 matching records. Apply changes with Search before exporting.
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          </Tooltip.Provider>
          <Suspense fallback={<span role="status">Loading editor options…</span>}>
            <WithEditorOptions options={editorOptions}>
              {(options) =>
                options ? (
                  <Button
                    className="max-sm:h-10"
                    aria-label="Add record"
                    onClick={startCreate}
                    disabled={pending || options.members.length === 0}
                  >
                    <Plus aria-hidden="true" />{' '}
                    <span>
                      Add<span className="max-sm:hidden"> record</span>
                    </span>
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
      </header>

      <RecordFilters search={search} filtered={filtered} />
      {download.error && (
        <Alert variant="destructive">
          <AlertDescription>{download.error.message}</AlertDescription>
        </Alert>
      )}

      {showForm && (
        <Suspense>
          <WithEditorOptions options={editorOptions}>
            {(options) =>
              options && (
                <RecordEditor
                  editing={editing}
                  options={options}
                  closeForm={closeForm}
                  editor={editor}
                  form={form}
                  pending={pending}
                  error={error}
                  chooseEvent={chooseEvent}
                />
              )
            }
          </WithEditorOptions>
        </Suspense>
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
        <RecordsTable
          {...{ records, truncated, editorOptions, historyFor, setHistoryFor, pending, startEdit }}
        />
      )}
    </div>
  );
}

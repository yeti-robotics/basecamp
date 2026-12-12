'use client';

import type {
  MeetingSchedule,
  PublishResult,
  DateRange as Range,
  ScheduleBreak,
  WeeklyTime as Time,
} from '@repo/contracts/events';
import { useForm, useStore } from '@tanstack/react-form';
import { Check, ChevronRight, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useHydrated } from '@/hooks/use-hydrated';
import type { Season } from '@/lib/seasons';
import { stringField } from '@/lib/submit-form';
import { zoneLabel, zoneName } from '@/lib/team-time-zone';
import { useServerMutation } from '@/lib/use-server-mutation';
import { type MeetingPreview, SchedulePreview, SchedulePublished } from './SchedulePreview';

type WeeklyTime = Time & { id: number };
type Period = Range & {
  id: number;
  initialStartsOn: string;
  collapsed: boolean;
  times: WeeklyTime[];
};
type Break = ScheduleBreak & { id: number };

type Schedule = {
  season: Season;
  name: string;
  location: string;
  periods: Period[];
  breaks: Break[];
};

const days = [
  [1, 'Monday', 'Mon'],
  [2, 'Tuesday', 'Tue'],
  [3, 'Wednesday', 'Wed'],
  [4, 'Thursday', 'Thu'],
  [5, 'Friday', 'Fri'],
  [6, 'Saturday', 'Sat'],
  [0, 'Sunday', 'Sun'],
] as const;
const blankTime = (id: number): WeeklyTime => ({ id, days: [], startsAt: '', endsAt: '' });
const maxPeriods = 12;
const inputStyle = 'h-11 min-w-0 text-base md:text-base motion-reduce:transition-none';
const fieldStyle = 'grid min-w-0 gap-2 text-sm font-medium';
const buttonStyle = 'min-h-11 motion-reduce:transition-none';
const boxStyle = 'min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5';
const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  hour: 'numeric',
  minute: '2-digit',
});

function blankPeriod(id: number, startsOn: string, timeId: number): Period {
  return {
    id,
    startsOn,
    initialStartsOn: startsOn,
    endsOn: '',
    collapsed: false,
    times: [blankTime(timeId)],
  };
}

function isCompletePeriod(period: Period, season: Season) {
  return (
    period.startsOn >= season.startsOn &&
    period.endsOn <= season.endsOn &&
    period.endsOn >= period.startsOn &&
    period.times.every(
      ({ days, startsAt, endsAt }) =>
        days.length > 0 && startsAt.length === 5 && endsAt.length === 5 && endsAt > startsAt,
    )
  );
}

function PeriodWeeklySummary({ times }: { times: WeeklyTime[] }) {
  return (
    <ul className="space-y-2 border-t pt-3 text-sm">
      {times.map((time) => (
        <li
          key={time.id}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 sm:grid-cols-[minmax(0,13rem)_1fr]"
        >
          <span className="font-medium">
            {days
              .filter(([day]) => time.days.includes(day))
              .map(([, , short]) => short)
              .join(', ')}
          </span>
          <span className="tabular-nums text-muted-foreground">
            {timeFormat.formatRange(
              new Date(`2000-01-01T${time.startsAt}:00Z`),
              new Date(`2000-01-01T${time.endsAt}:00Z`),
            )}{' '}
            {zoneLabel}
          </span>
        </li>
      ))}
    </ul>
  );
}

function DateRangeFields({
  range,
  season,
  onChange,
  singleDayAllowed = false,
}: {
  range: Range;
  season: Season;
  onChange: (range: Range) => void;
  singleDayAllowed?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label htmlFor={`${id}-first-date`} className={fieldStyle}>
        First date
        <Input
          id={`${id}-first-date`}
          className={inputStyle}
          type="date"
          min={season.startsOn}
          max={season.endsOn}
          required
          value={range.startsOn}
          onChange={(event) => onChange({ ...range, startsOn: event.target.value })}
        />
      </label>
      <label htmlFor={`${id}-last-date`} className={fieldStyle}>
        {singleDayAllowed ? 'Last date (optional)' : 'Last date'}
        <Input
          id={`${id}-last-date`}
          className={inputStyle}
          type="date"
          min={range.startsOn || season.startsOn}
          max={season.endsOn}
          required={!singleDayAllowed}
          value={range.endsOn}
          onChange={(event) => onChange({ ...range, endsOn: event.target.value })}
        />
      </label>
    </div>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      className="size-11 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:text-destructive focus-visible:ring-destructive/30 motion-reduce:transition-none dark:hover:bg-destructive/20"
      onClick={onClick}
    >
      <Trash2 aria-hidden="true" />
    </Button>
  );
}

function WeeklyTimeFields({
  time,
  index,
  onChange,
  onRemove,
  attempted,
}: {
  time: WeeklyTime;
  index: number;
  onChange: (time: WeeklyTime) => void;
  onRemove?: () => void;
  attempted: boolean;
}) {
  const id = useId();
  const missingDays = attempted && time.days.length === 0;
  const invalidEnd = attempted && time.endsAt === time.startsAt;
  return (
    <fieldset
      className="grid min-w-0 gap-3 border-t pt-4 xl:grid-cols-[1fr_1fr_auto] xl:items-start"
      aria-label={`Weekly time ${index + 1}`}
      id={`weekly-time-${time.id}`}
      tabIndex={-1}
    >
      <div className="min-w-0 space-y-2">
        <p className="text-sm font-medium">Meeting days</p>
        <fieldset
          className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap"
          aria-label="Meeting days"
          aria-describedby={missingDays ? `${id}-days-error` : undefined}
          aria-invalid={missingDays}
          tabIndex={-1}
        >
          {days.map(([day, full, short]) => (
            <label
              key={day}
              className="relative flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border bg-background px-1.5 text-sm font-medium has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2"
            >
              <input
                type="checkbox"
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                aria-label={full}
                checked={time.days.includes(day)}
                onChange={(event) =>
                  onChange({
                    ...time,
                    days: event.target.checked
                      ? [...time.days, day]
                      : time.days.filter((value) => value !== day),
                  })
                }
              />
              {short}
            </label>
          ))}
        </fieldset>
        {missingDays && (
          <p id={`${id}-days-error`} className="text-sm text-destructive">
            Choose at least one day.
          </p>
        )}
      </div>
      <div className="grid items-start gap-3 min-[360px]:grid-cols-2">
        <label htmlFor={`${id}-start-time`} className={fieldStyle}>
          Start time ({zoneLabel})
          <Input
            id={`${id}-start-time`}
            type="time"
            className={inputStyle}
            required
            value={time.startsAt}
            onChange={(event) => onChange({ ...time, startsAt: event.target.value })}
          />
        </label>
        <label htmlFor={`${id}-end-time`} className={fieldStyle}>
          End time ({zoneLabel})
          <Input
            id={`${id}-end-time`}
            type="time"
            className={inputStyle}
            required
            value={time.endsAt}
            min={time.startsAt || undefined}
            aria-invalid={invalidEnd}
            aria-describedby={invalidEnd ? `${id}-end-error` : undefined}
            onChange={(event) => onChange({ ...time, endsAt: event.target.value })}
          />
          {invalidEnd && (
            <span id={`${id}-end-error`} className="text-sm font-normal text-destructive">
              End time must be after start time.
            </span>
          )}
        </label>
      </div>
      {onRemove && (
        <div className="justify-self-end xl:mt-7">
          <RemoveButton label={`Remove weekly time ${index + 1}`} onClick={onRemove} />
        </div>
      )}
    </fieldset>
  );
}

export function MeetingScheduleForm({
  seasons,
  preferredSeasonId,
  today,
}: {
  seasons: Season[];
  preferredSeasonId: number | null;
  today: string;
}) {
  const initialSeason = seasons.find((item) => item.id === preferredSeasonId) ?? seasons[0]!;
  const nextId = useRef(2);
  function suggestedStart(item: Season) {
    return today >= item.startsOn && today <= item.endsOn ? today : item.startsOn;
  }
  const [removedPeriod, setRemovedPeriod] = useState<{ period: Period; index: number } | null>(
    null,
  );
  const [preview, setPreview] = useState<MeetingPreview | null>(null);
  const [published, setPublished] = useState<PublishResult | null>(null);
  const ready = useHydrated();
  const { mutate: submit, isPending: pending } = useServerMutation({
    mutationFn: submitSchedule,
    onSuccess: (result) => {
      if ('preview' in result) setPreview(result.preview);
      else setPublished(result.published);
    },
    onError: (error) => showError(error.message),
  });
  const formRef = useRef<HTMLFormElement>(null);
  const defaultValues: Schedule = {
    season: initialSeason,
    name: 'Team meeting',
    location: '',
    periods: [blankPeriod(0, suggestedStart(initialSeason), 1)],
    breaks: [],
  };
  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => {
      submit({ mode: 'preview', schedule: value });
    },
  });
  const [attempted, setAttempted] = useState(false);
  const season = useStore(form.store, (state) => state.values.season);
  const periods = useStore(form.store, (state) => state.values.periods);
  const breaks = useStore(form.store, (state) => state.values.breaks);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const setupHeading = useRef<HTMLHeadingElement>(null);

  function showError(message: string) {
    setError(message);
    requestAnimationFrame(() => errorRef.current?.focus());
  }

  function updatePeriod(period: Period) {
    form.setFieldValue('periods', (current) =>
      current.map((item) => (item.id === period.id ? period : item)),
    );
  }

  function focusById(id: string) {
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  function addPeriod() {
    const id = nextId.current++;
    const priorEnd = periods.at(-1)?.endsOn;
    const nextDate =
      priorEnd && priorEnd < season.endsOn
        ? new Date(Date.parse(priorEnd) + 86_400_000).toISOString().slice(0, 10)
        : '';
    const newPeriod = blankPeriod(id, nextDate, nextId.current++);
    form.setFieldValue('periods', [
      ...periods.map((period) => ({ ...period, collapsed: isCompletePeriod(period, season) })),
      newPeriod,
    ]);
    if (periods.length + 1 === maxPeriods) setRemovedPeriod(null);
    focusById(`schedule-period-${id}`);
  }

  function removePeriod(period: Period, index: number) {
    form.setFieldValue('periods', (current) => current.filter((item) => item.id !== period.id));
    const populated =
      period.startsOn !== period.initialStartsOn ||
      period.endsOn !== '' ||
      period.times.some((time) => time.days.length > 0 || time.startsAt || time.endsAt);
    if (populated) {
      setRemovedPeriod({ period, index });
      focusById('undo-schedule-period');
    } else {
      focusById('add-schedule-period');
    }
  }

  function restorePeriod() {
    if (!removedPeriod) return;
    const { period } = removedPeriod;
    const restored = { ...period, collapsed: period.collapsed && isCompletePeriod(period, season) };
    form.setFieldValue('periods', (current) => [...current, restored].sort((a, b) => a.id - b.id));
    setRemovedPeriod(null);
    focusById(`schedule-period-${restored.id}`);
  }

  async function submitSchedule({
    mode,
    schedule,
  }: {
    mode: 'preview' | 'publish';
    schedule: Schedule;
  }) {
    const { season, name, location, periods, breaks } = schedule;
    setError('');
    const response = await fetch(
      mode === 'preview' ? '/api/events/recurring/preview' : '/api/events/recurring',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seasonId: season.id,
          name,
          location,
          periods: periods.map(({ startsOn, endsOn, times }) => ({
            startsOn,
            endsOn,
            times: times.map(({ days, startsAt, endsAt }) => ({ days, startsAt, endsAt })),
          })),
          breaks: breaks.map(({ name, startsOn, endsOn }) => ({
            name,
            startsOn,
            endsOn: endsOn || startsOn,
          })),
        } satisfies MeetingSchedule),
      },
    ).catch(() => {
      throw new Error('Basecamp could not reach the calendar service. Try again.');
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
      throw new Error(
        typeof result?.message === 'string' ? result.message : 'Try again in a moment.',
      );
    }
    return mode === 'preview' ? { preview: result } : { published: result };
  }

  function previewSchedule() {
    if (pending) return;
    setAttempted(true);
    if (
      periods.some((period) =>
        period.times.some((time) => !time.days.length || time.endsAt === time.startsAt),
      )
    ) {
      requestAnimationFrame(() =>
        formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    void form.handleSubmit();
  }

  if (published && preview) return <SchedulePublished {...published} preview={preview} />;

  const feedback = error && (
    <div ref={errorRef} tabIndex={-1}>
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    </div>
  );

  if (preview) {
    return (
      <SchedulePreview
        preview={preview}
        pending={pending}
        feedback={feedback}
        onPublish={() => submit({ mode: 'publish', schedule: form.state.values })}
        onEdit={() => {
          setError('');
          setPreview(null);
          requestAnimationFrame(() => {
            window.scrollTo(0, 0);
            setupHeading.current?.focus({ preventScroll: true });
          });
        }}
      />
    );
  }

  return (
    <form
      ref={formRef}
      onSubmit={(event) => {
        event.preventDefault();
        previewSchedule();
      }}
      className="space-y-8"
    >
      <header className="space-y-2">
        <h1 ref={setupHeading} tabIndex={-1} className="text-3xl font-semibold tracking-tight">
          Schedule recurring meetings
        </h1>
        <p className="max-w-prose text-muted-foreground">
          Set your weekly meeting times, skip breaks, and review the dates before publishing.
        </p>
      </header>
      <fieldset disabled={!ready || pending} className="min-w-0 space-y-8">
        <section aria-labelledby="meeting-details" className={boxStyle}>
          <h2 id="meeting-details" className="text-lg font-semibold">
            Meeting details
          </h2>
          <div className="grid gap-4 lg:grid-cols-3">
            <label htmlFor="schedule-name" className={fieldStyle}>
              Meeting name
              <form.Field name="name">
                {(field) => (
                  <Input
                    id="schedule-name"
                    className={inputStyle}
                    required
                    {...stringField(field)}
                  />
                )}
              </form.Field>
            </label>
            <label htmlFor="schedule-location" className={fieldStyle}>
              Location
              <form.Field name="location">
                {(field) => (
                  <Input
                    id="schedule-location"
                    className={inputStyle}
                    required
                    {...stringField(field)}
                  />
                )}
              </form.Field>
            </label>
            <label className={fieldStyle}>
              Season
              <select
                className="h-11 min-w-0 rounded-lg border border-input bg-background px-2.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={season.id}
                onChange={(event) => {
                  const selected = seasons.find((item) => item.id === Number(event.target.value));
                  if (!selected) return;
                  form.setFieldValue('season', selected);
                  if (
                    periods.length === 1 &&
                    periods[0]?.startsOn === suggestedStart(season) &&
                    !periods[0].endsOn
                  ) {
                    const startsOn = suggestedStart(selected);
                    updatePeriod({ ...periods[0], startsOn, initialStartsOn: startsOn });
                  } else {
                    form.setFieldValue('periods', (current) =>
                      current.map((period) =>
                        period.collapsed && !isCompletePeriod(period, selected)
                          ? { ...period, collapsed: false }
                          : period,
                      ),
                    );
                  }
                }}
              >
                {seasons.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section aria-labelledby="schedule-periods" className="space-y-4">
          <div className="space-y-1">
            <h2 id="schedule-periods" className="text-lg font-semibold">
              Weekly schedule
            </h2>
            <p className="text-sm text-muted-foreground">
              All times use {zoneName}. Add a period when hours change, such as at the start of
              build season.
            </p>
          </div>
          {periods.map((period, index) => {
            const label = `Schedule period ${index + 1}`;
            const complete = isCompletePeriod(period, season);
            const collapsed = period.collapsed && complete;
            const groupId = `schedule-period-${period.id}`;
            return (
              <fieldset
                key={period.id}
                className={boxStyle}
                aria-label={label}
                id={groupId}
                tabIndex={-1}
              >
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <div className="min-w-0 self-center">
                    <h3 className="font-semibold">
                      {collapsed
                        ? dateFormat.formatRange(new Date(period.startsOn), new Date(period.endsOn))
                        : label}
                    </h3>
                    {collapsed && <p className="mt-1 text-sm text-muted-foreground">{label}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {collapsed && (
                      <Button
                        id={`${groupId}-edit`}
                        type="button"
                        variant="outline"
                        className={buttonStyle}
                        aria-label={`Edit schedule period ${index + 1}`}
                        aria-expanded={false}
                        aria-controls={`${groupId}-fields`}
                        onClick={() => {
                          updatePeriod({ ...period, collapsed: false });
                          focusById(groupId);
                        }}
                      >
                        <Pencil aria-hidden="true" /> Edit
                      </Button>
                    )}
                    {periods.length > 1 && (
                      <RemoveButton
                        label={`Remove schedule period ${index + 1}`}
                        onClick={() => removePeriod(period, index)}
                      />
                    )}
                  </div>
                </div>
                <div id={`${groupId}-fields`} className="space-y-4">
                  {collapsed ? (
                    <PeriodWeeklySummary times={period.times} />
                  ) : (
                    <>
                      <DateRangeFields
                        range={period}
                        season={season}
                        onChange={(range) => updatePeriod({ ...period, ...range })}
                      />
                      {period.times.map((time, timeIndex) => (
                        <WeeklyTimeFields
                          key={time.id}
                          time={time}
                          index={timeIndex}
                          attempted={attempted}
                          onChange={(changed) =>
                            updatePeriod({
                              ...period,
                              times: period.times.map((item) =>
                                item.id === time.id ? changed : item,
                              ),
                            })
                          }
                          onRemove={
                            period.times.length > 1
                              ? () =>
                                  updatePeriod({
                                    ...period,
                                    times: period.times.filter((item) => item.id !== time.id),
                                  })
                              : undefined
                          }
                        />
                      ))}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {period.times.length < 14 && (
                          <Button
                            type="button"
                            variant="outline"
                            className={buttonStyle}
                            onClick={() => {
                              const id = nextId.current++;
                              updatePeriod({ ...period, times: [...period.times, blankTime(id)] });
                              focusById(`weekly-time-${id}`);
                            }}
                          >
                            <Plus aria-hidden="true" /> Add weekly time
                          </Button>
                        )}
                        {complete && (
                          <Button
                            type="button"
                            variant="ghost"
                            className={`${buttonStyle} ms-auto`}
                            aria-label={`Done editing schedule period ${index + 1}`}
                            onClick={() => {
                              updatePeriod({ ...period, collapsed: true });
                              focusById(`${groupId}-edit`);
                            }}
                          >
                            <Check aria-hidden="true" /> Done
                          </Button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </fieldset>
            );
          })}
          {removedPeriod && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border bg-muted/40 px-4 py-2 text-sm">
              <p id="removed-schedule-period" role="status">
                Schedule period {removedPeriod.index + 1} removed.
              </p>
              <Button
                id="undo-schedule-period"
                type="button"
                variant="ghost"
                className={buttonStyle}
                aria-describedby="removed-schedule-period"
                onClick={restorePeriod}
              >
                <Undo2 aria-hidden="true" /> Undo
              </Button>
            </div>
          )}
          {periods.length < maxPeriods && (
            <Button
              id="add-schedule-period"
              type="button"
              variant="outline"
              className={buttonStyle}
              onClick={addPeriod}
            >
              <Plus aria-hidden="true" /> Add schedule period
            </Button>
          )}
        </section>

        <section aria-labelledby="breaks" className="space-y-4">
          <div className="space-y-1">
            <h2 id="breaks" className="text-lg font-semibold">
              Breaks
            </h2>
            <p className="text-sm text-muted-foreground">
              Skip a single holiday or several days in a row.
            </p>
          </div>
          {breaks.map((item, index) => (
            <fieldset
              key={item.id}
              className={boxStyle}
              aria-label={`Break ${index + 1}`}
              id={`schedule-break-${item.id}`}
              tabIndex={-1}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-medium">Break {index + 1}</h3>
                <RemoveButton
                  label={`Remove break ${index + 1}`}
                  onClick={() => void form.removeFieldValue('breaks', index)}
                />
              </div>
              <label htmlFor={`break-name-${item.id}`} className={fieldStyle}>
                Break name
                <Input
                  id={`break-name-${item.id}`}
                  className={inputStyle}
                  required
                  maxLength={100}
                  placeholder="Winter break"
                  value={item.name}
                  onChange={(event) =>
                    form.setFieldValue(`breaks[${index}].name`, event.target.value)
                  }
                />
              </label>
              <DateRangeFields
                range={item}
                season={season}
                singleDayAllowed
                onChange={(range) => form.setFieldValue(`breaks[${index}]`, { ...item, ...range })}
              />
            </fieldset>
          ))}
          {breaks.length < 24 && (
            <Button
              type="button"
              variant="outline"
              className={buttonStyle}
              onClick={() => {
                const id = nextId.current++;
                form.pushFieldValue('breaks', { id, name: '', startsOn: '', endsOn: '' });
                focusById(`schedule-break-${id}`);
              }}
            >
              <Plus aria-hidden="true" /> Add break
            </Button>
          )}
        </section>
      </fieldset>

      <div className="space-y-3 border-t pt-5">
        {feedback}
        <Button type="submit" className={buttonStyle} disabled={!ready || pending}>
          {pending ? 'Preparing preview…' : 'Preview schedule'}
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}

'use client';

import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Season } from '@/lib/seasons';
import { type MeetingPreview, SchedulePreview, SchedulePublished } from './SchedulePreview';

type Range = { startsOn: string; endsOn: string };
type WeeklyTime = { id: number; days: number[]; startsAt: string; endsAt: string };
type Period = Range & { id: number; times: WeeklyTime[] };
type Break = Range & { id: number; name: string };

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
const inputStyle = 'h-11 min-w-0 text-base md:text-base motion-reduce:transition-none';
const fieldStyle = 'grid min-w-0 gap-2 text-sm font-medium';
const buttonStyle = 'min-h-11 motion-reduce:transition-none';
const boxStyle = 'min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5';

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
      aria-label={label}
      className="size-11 text-muted-foreground motion-reduce:transition-none"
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
      className="min-w-0 space-y-3 border-t pt-4"
      aria-label={`Weekly time ${index + 1}`}
      id={`weekly-time-${time.id}`}
      tabIndex={-1}
    >
      <div className="flex min-h-7 items-center justify-between gap-2">
        <p className="text-sm font-medium">Weekly time {index + 1}</p>
        {onRemove && <RemoveButton label={`Remove weekly time ${index + 1}`} onClick={onRemove} />}
      </div>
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
      <div className="grid grid-cols-2 gap-3">
        <label htmlFor={`${id}-start-time`} className={fieldStyle}>
          Start time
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
          End time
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
  const [season, setSeason] = useState(
    () => seasons.find((item) => item.id === preferredSeasonId) ?? seasons[0]!,
  );
  const [name, setName] = useState('Team meeting');
  const [location, setLocation] = useState('');
  const nextId = useRef(2);
  function suggestedStart(item: Season) {
    return today >= item.startsOn && today <= item.endsOn ? today : item.startsOn;
  }
  const [periods, setPeriods] = useState<Period[]>([
    { id: 0, startsOn: suggestedStart(season), endsOn: '', times: [blankTime(1)] },
  ]);
  const [breaks, setBreaks] = useState<Break[]>([]);
  const [preview, setPreview] = useState<MeetingPreview | null>(null);
  const [published, setPublished] = useState<{
    published: number;
    alreadyScheduled: number;
  } | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [pending, setPending] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const setupHeading = useRef<HTMLHeadingElement>(null);

  function showError(message: string) {
    setError(message);
    requestAnimationFrame(() => errorRef.current?.focus());
  }

  function updatePeriod(period: Period) {
    setPeriods((current) => current.map((item) => (item.id === period.id ? period : item)));
  }

  function focusGroup(id: string) {
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  function addPeriod() {
    const id = nextId.current++;
    const priorEnd = periods.at(-1)?.endsOn;
    const nextDate =
      priorEnd && priorEnd < season.endsOn
        ? new Date(Date.parse(priorEnd) + 86_400_000).toISOString().slice(0, 10)
        : '';
    setPeriods([
      ...periods,
      {
        id,
        startsOn: nextDate,
        endsOn: '',
        times: [blankTime(nextId.current++)],
      },
    ]);
    focusGroup(`schedule-period-${id}`);
  }

  async function submit(mode: 'preview' | 'publish') {
    if (pending) return;
    setPending(true);
    setError('');
    try {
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
          }),
        },
      );
      const result = await response.json();
      if (!response.ok) {
        showError(typeof result.message === 'string' ? result.message : 'Try again in a moment.');
      } else if (mode === 'preview') {
        setPreview(result);
      } else {
        setPublished(result);
      }
    } catch {
      showError('Basecamp could not reach the calendar service. Try again.');
    } finally {
      setPending(false);
    }
  }

  function previewSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (
      periods.some((period) =>
        period.times.some((time) => !time.days.length || time.endsAt === time.startsAt),
      )
    ) {
      requestAnimationFrame(() =>
        form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    void submit('preview');
  }

  if (published) return <SchedulePublished {...published} />;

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
        onPublish={() => void submit('publish')}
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
    <form ref={form} onSubmit={previewSchedule} className="space-y-8">
      <fieldset disabled={!ready || pending} className="min-w-0 space-y-8">
        <section aria-labelledby="meeting-details" className={boxStyle}>
          <h2
            ref={setupHeading}
            id="meeting-details"
            tabIndex={-1}
            className="text-lg font-semibold"
          >
            Meeting details
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label htmlFor="schedule-name" className={fieldStyle}>
              Meeting name
              <Input
                id="schedule-name"
                className={inputStyle}
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label htmlFor="schedule-location" className={fieldStyle}>
              Location
              <Input
                id="schedule-location"
                className={inputStyle}
                required
                value={location}
                onChange={(event) => setLocation(event.target.value)}
              />
            </label>
            <label className={fieldStyle}>
              Season
              <select
                className="h-11 min-w-0 rounded-lg border border-input bg-background px-2.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={season.id}
                onChange={(event) => {
                  const selected = seasons.find((item) => item.id === Number(event.target.value));
                  if (!selected) return;
                  setSeason(selected);
                  if (
                    periods.length === 1 &&
                    periods[0]?.startsOn === suggestedStart(season) &&
                    !periods[0].endsOn
                  ) {
                    updatePeriod({ ...periods[0], startsOn: suggestedStart(selected) });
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
              Add another period when hours change, such as at the start of build season. Use
              Eastern time.
            </p>
          </div>
          {periods.map((period, index) => (
            <fieldset
              key={period.id}
              className={boxStyle}
              aria-label={`Schedule period ${index + 1}`}
              id={`schedule-period-${period.id}`}
              tabIndex={-1}
            >
              <div className="flex min-h-7 items-center justify-between gap-2">
                <h3 className="font-medium">Schedule period {index + 1}</h3>
                {periods.length > 1 && (
                  <RemoveButton
                    label={`Remove schedule period ${index + 1}`}
                    onClick={() => setPeriods(periods.filter((item) => item.id !== period.id))}
                  />
                )}
              </div>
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
                      times: period.times.map((item) => (item.id === time.id ? changed : item)),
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
              {period.times.length < 14 && (
                <Button
                  type="button"
                  variant="outline"
                  className={buttonStyle}
                  onClick={() => {
                    const id = nextId.current++;
                    updatePeriod({ ...period, times: [...period.times, blankTime(id)] });
                    focusGroup(`weekly-time-${id}`);
                  }}
                >
                  <Plus aria-hidden="true" /> Add weekly time
                </Button>
              )}
            </fieldset>
          ))}
          {periods.length < 12 && (
            <Button type="button" variant="outline" className={buttonStyle} onClick={addPeriod}>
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
                  onClick={() => setBreaks(breaks.filter((entry) => entry.id !== item.id))}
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
                    setBreaks(
                      breaks.map((entry) =>
                        entry.id === item.id ? { ...entry, name: event.target.value } : entry,
                      ),
                    )
                  }
                />
              </label>
              <DateRangeFields
                range={item}
                season={season}
                singleDayAllowed
                onChange={(range) =>
                  setBreaks(
                    breaks.map((entry) => (entry.id === item.id ? { ...entry, ...range } : entry)),
                  )
                }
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
                setBreaks([...breaks, { id, name: '', startsOn: '', endsOn: '' }]);
                focusGroup(`schedule-break-${id}`);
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

'use client';

import { format, isValid, parseISO } from 'date-fns';
import { CalendarClock, ChevronDown } from 'lucide-react';
import Form from 'next/form';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { attendanceDateTime } from '@/lib/absence-requests';
import { toLocalDateTimeInput } from '@/lib/dates';
import { useTeamTimeZone } from '@/lib/use-team-time-zone';

const shortcuts = [
  [5, '5 minutes ago'],
  [15, '15 minutes ago'],
  [30, '30 minutes ago'],
  [60, '1 hour ago'],
  [120, '2 hours ago'],
  [240, '4 hours ago'],
] as const;

export function TimePicker({ live, instant }: { live: boolean; instant?: string }) {
  const { teamZone, zoneLabel } = useTeamTimeZone();
  const [open, setOpen] = useState(false);
  const label = live
    ? 'Live now'
    : instant
      ? `${attendanceDateTime(teamZone).format(Date.parse(instant))} ${zoneLabel}`
      : 'Choose time';
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label={live ? 'Live now, choose time' : `Attendance at ${label}`}
          className={`max-w-full px-3 sm:h-10 max-sm:gap-2 max-sm:whitespace-normal max-sm:h-auto max-sm:min-h-11 max-sm:py-2 ${live ? '' : 'max-sm:flex-1'}`}
        >
          {live ? (
            <span className="size-2 rounded-full bg-emerald-500" />
          ) : (
            <CalendarClock aria-hidden="true" />
          )}
          {label}
          <ChevronDown aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={{ left: 20, right: 20, top: 8, bottom: 8 }}
        sideOffset={8}
        aria-label="Attendance time"
        className="w-[calc(100vw-40px)] max-w-md rounded-xl sm:w-auto max-h-[var(--radix-popover-content-available-height)] overflow-auto p-0"
      >
        <TimeOptions instant={live ? undefined : instant} close={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

function TimeOptions({ instant, close }: { instant?: string; close: () => void }) {
  const router = useRouter();
  const { teamZone, zoneName } = useTeamTimeZone();
  const [today] = useState(() => toLocalDateTimeInput(new Date().toISOString(), 16, teamZone));
  const original = instant && toLocalDateTimeInput(instant, 16, teamZone);
  const [value, setValue] = useState(original || today);
  const selected = parseISO(value.slice(0, 10));
  const end = parseISO(today.slice(0, 10));
  const [month, setMonth] = useState(selected);
  return (
    <div className="flex flex-col sm:flex-row">
      <div className="grid grid-cols-2 gap-2 border-b p-4 sm:gap-1 sm:p-2 sm:flex sm:flex-col sm:border-r sm:border-b-0">
        <p className="col-span-2 pb-1 sm:px-2 sm:py-1 text-sm sm:text-xs font-medium text-muted-foreground">
          Quick select
        </p>
        {shortcuts.map(([minutes, label]) => (
          <Button
            key={minutes}
            variant="ghost"
            className="max-sm:h-11 max-sm:bg-muted/60 sm:justify-start"
            onClick={() => {
              const at = new Date(Date.now() - minutes * 60000);
              at.setUTCSeconds(0, 0);
              router.push(`/attendance/present?at=${encodeURIComponent(at.toISOString())}`);
              close();
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="sm:w-[272px]">
        <Calendar
          mode="single"
          required
          month={month}
          onMonthChange={setMonth}
          selected={isValid(selected) ? selected : undefined}
          today={end}
          endMonth={end}
          disabled={{ after: end }}
          onSelect={(date) => {
            setValue(`${format(date, 'yyyy-MM-dd')}T${value.slice(11) || '00:00'}`);
            setMonth(date);
          }}
          className="mx-auto sm:w-fit max-sm:p-4 max-sm:[&_nav]:inset-x-4 max-sm:[&_nav]:top-4 max-sm:[&_th]:flex-1 max-sm:[&_td]:flex-1 max-sm:[&_td]:h-10 max-sm:[&_button]:size-10 max-sm:[&_td_button]:w-full max-sm:[&_td]:min-w-0"
          classNames={{ selected: 'rounded-md bg-primary text-primary-foreground' }}
        />
        <Form
          action="/attendance/present"
          prefetch={false}
          className="grid gap-3 border-t p-4 sm:gap-2 sm:p-3"
          onSubmit={close}
        >
          <label htmlFor="snapshot-at" className="text-xs font-medium text-muted-foreground">
            Team date and time · {zoneName}
          </label>
          <Input
            id="snapshot-at"
            className="max-sm:h-11"
            type="datetime-local"
            required
            value={value}
            onChange={(event) => {
              const next = event.target.value;
              setValue(next);
              const date = parseISO(next.slice(0, 10));
              if (isValid(date)) setMonth(date);
            }}
          />
          {/* An unchanged wall time can refer to the second occurrence of a repeated hour. */}
          <input type="hidden" name="at" value={instant && value === original ? instant : value} />
          <Button className="max-sm:h-11" type="submit">
            Apply
          </Button>
        </Form>
      </div>
    </div>
  );
}

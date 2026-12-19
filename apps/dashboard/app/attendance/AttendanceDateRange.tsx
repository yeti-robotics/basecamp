import { format, isValid, parseISO } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

function calendarDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = parseISO(value);
  return isValid(date) ? date : undefined;
}

function rangeLabel(start?: Date, end?: Date) {
  if (start && end) {
    if (start.getTime() === end.getTime()) return format(start, 'MMM d, yyyy');
    const first = start.getFullYear() === end.getFullYear() ? 'MMM d' : 'MMM d, yyyy';
    return `${format(start, first)} – ${format(end, 'MMM d, yyyy')}`;
  }
  if (start) return `From ${format(start, 'MMM d, yyyy')}`;
  if (end) return `Through ${format(end, 'MMM d, yyyy')}`;
  return 'Date range';
}

export function AttendanceDateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const [endpoint, setEndpoint] = useState<'From' | 'To' | null>(null);
  const start = calendarDay(from);
  const end = calendarDay(to);
  const label = rangeLabel(start, end);
  const initialEndpoint = start && !end ? 'To' : 'From';

  function selectDay(date: Date) {
    const day = format(date, 'yyyy-MM-dd');
    if (endpoint === 'From') {
      onChange(day, end && day <= to ? to : '');
      setEndpoint('To');
    } else {
      if (start && day < from) onChange(day, from);
      else onChange(from, day);
      setEndpoint(null);
    }
  }

  return (
    <>
      <Popover
        open={endpoint !== null}
        onOpenChange={(open) => setEndpoint(open ? initialEndpoint : null)}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="w-full min-w-0 justify-start font-normal"
            aria-label={start || end ? `Date range, ${label}` : label}
          >
            <CalendarDays aria-hidden="true" />
            <span className="truncate">{label}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" aria-label="Date range" className="w-auto p-0">
          <div className="grid grid-cols-2 gap-2 px-3 pt-3">
            {(['From', 'To'] as const).map((side) => {
              const date = side === 'From' ? start : end;
              return (
                <Button
                  key={side}
                  type="button"
                  variant={endpoint === side ? 'secondary' : 'outline'}
                  aria-pressed={endpoint === side}
                  className="h-auto flex-col items-start gap-0 py-1"
                  onClick={() => setEndpoint(side)}
                >
                  <span className="text-xs text-muted-foreground">{side}</span>
                  {date ? format(date, 'MMM d, yyyy') : 'Any date'}
                </Button>
              );
            })}
          </div>
          <Calendar
            mode="range"
            aria-label={`${endpoint ?? initialEndpoint} date`}
            selected={{ from: start, to: end }}
            defaultMonth={start ?? end}
            onSelect={(_, date) => selectDay(date)}
            classNames={{ range_middle: 'bg-muted text-foreground' }}
          />
          <div className="flex items-center justify-between border-t p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange('', '');
                setEndpoint('From');
              }}
            >
              Clear dates
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setEndpoint(null)}>
              Done
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
    </>
  );
}

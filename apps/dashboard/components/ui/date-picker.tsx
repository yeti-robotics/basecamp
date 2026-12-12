'use client';

import { cn } from 'cn';
import { format, isValid, parseISO } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { dateFormatterByZone, TEAM_TIME_ZONE } from '@/lib/team-time-zone';

const calendarDateByZone = dateFormatterByZone('sv-SE');

function DatePicker({
  timeZone = TEAM_TIME_ZONE,
  id,
  label,
  value,
  onValueChange,
  name,
  placeholder = 'Select date',
  required = false,
  disabled = false,
}: {
  timeZone?: string;
  id?: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  name?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const today = parseISO(calendarDateByZone(timeZone).format(new Date()));
  const parsedDate = value ? parseISO(value) : undefined;
  const selectedDate = parsedDate && isValid(parsedDate) ? parsedDate : undefined;

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            aria-label={label}
            aria-required={required || undefined}
            disabled={disabled}
            className={cn(
              'w-full justify-start text-left font-normal',
              !selectedDate && 'text-muted-foreground',
            )}
          >
            <CalendarDays aria-hidden="true" />
            <span className="truncate">
              {selectedDate ? format(selectedDate, 'MMM d, yyyy') : placeholder}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-label={`${label} calendar`}
          className="w-auto p-0"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <Calendar
            aria-label={`${label} calendar`}
            mode="single"
            selected={selectedDate}
            today={today}
            defaultMonth={selectedDate ?? today}
            onSelect={(date) => {
              onValueChange(date ? format(date, 'yyyy-MM-dd') : '');
              setOpen(false);
            }}
            autoFocus
          />
        </PopoverContent>
      </Popover>
      {name && <input type="hidden" name={name} value={value} />}
    </>
  );
}

export { DatePicker };

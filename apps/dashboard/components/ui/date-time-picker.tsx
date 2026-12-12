'use client';

import { Clock } from 'lucide-react';
import { DatePicker } from '@/components/ui/date-picker';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';

function DateTimePicker({
  timeZone,
  id,
  label,
  value,
  onValueChange,
  required,
}: {
  timeZone?: string;
  id: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  required: boolean;
}) {
  const [date = '', time = ''] = value.split('T');
  const dateId = `${id}-date`;
  const timeId = `${id}-time`;

  return (
    <div className="flex flex-wrap gap-2">
      <div className="min-w-36 flex-1 space-y-2">
        <Label htmlFor={dateId}>{label} date</Label>
        <DatePicker
          timeZone={timeZone}
          id={dateId}
          label={`${label} date`}
          value={date}
          required={required || Boolean(time)}
          onValueChange={(nextDate) => onValueChange(nextDate ? `${nextDate}T${time}` : '')}
        />
      </div>
      <div className="min-w-32 space-y-2">
        <Label htmlFor={timeId}>{label} time</Label>
        <InputGroup>
          <InputGroupAddon aria-hidden="true">
            <Clock />
          </InputGroupAddon>
          <InputGroupInput
            id={timeId}
            type="time"
            value={time}
            required={required || Boolean(date)}
            onChange={(event) => {
              const nextTime = event.target.value;
              onValueChange(date || nextTime ? `${date}T${nextTime}` : '');
            }}
          />
        </InputGroup>
      </div>
    </div>
  );
}

function isCompleteLocalDateTime(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}Z`));
}

export { DateTimePicker, isCompleteLocalDateTime };

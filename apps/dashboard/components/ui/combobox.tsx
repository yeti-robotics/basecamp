'use client';

import { Command } from 'cmdk';
import { cn } from 'cn';
import { Check, ChevronsUpDown } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

type ComboboxOption = {
  value: string;
  label: string;
};

function Combobox({
  options,
  value,
  onValueChange,
  placeholder,
  searchPlaceholder,
  emptyMessage,
  id,
}: {
  options: ComboboxOption[];
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  searchPlaceholder: string;
  emptyMessage: string;
  id: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between font-normal"
        >
          <span className={cn('truncate', !selected && 'text-muted-foreground')}>
            {selected?.label ?? placeholder}
          </span>
          <ChevronsUpDown aria-hidden="true" className="ml-2 size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
        <Command
          label={searchPlaceholder}
          data-slot="command"
          className="flex h-full w-full flex-col overflow-hidden bg-popover text-popover-foreground"
        >
          <div
            className="flex items-center border-b px-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring"
            cmdk-input-wrapper=""
          >
            <Command.Input
              data-slot="command-input"
              className="flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground"
              placeholder={searchPlaceholder}
            />
          </div>
          <Command.List
            data-slot="command-list"
            className="max-h-64 overflow-y-auto overscroll-contain overflow-x-hidden p-1"
          >
            <Command.Empty
              data-slot="command-empty"
              className="py-6 text-center text-sm text-muted-foreground"
            >
              {emptyMessage}
            </Command.Empty>
            <Command.Group
              data-slot="command-group"
              className="overflow-hidden p-1 text-foreground"
            >
              {options.map((option) => (
                <Command.Item
                  data-slot="command-item"
                  className="relative flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none aria-selected:bg-yeti-blue/15 aria-selected:text-yeti-blue"
                  key={option.value}
                  value={`${option.label} ${option.value}`}
                  onSelect={() => {
                    onValueChange(option.value);
                    setOpen(false);
                  }}
                >
                  <Check
                    aria-hidden="true"
                    className={cn('size-4', value === option.value ? 'opacity-100' : 'opacity-0')}
                  />
                  <span className="truncate">{option.label}</span>
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export { Combobox };

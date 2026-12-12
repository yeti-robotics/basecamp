import { ChevronDown, Download, Search, X } from 'lucide-react';
import { useRef, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { defaultRosterFilters, type RosterFilters, roleLabels } from './roster-utils';

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-9 text-xs font-medium dark:bg-input/30" aria-label={label}>
        <SelectValue>
          {value === 'all' && (label === 'Role' || label === 'Experience') ? label : options[value]}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {Object.entries(options).map(([id, text]) => (
          <SelectItem key={id} value={id}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const subscribe = () => () => {};

export function RosterToolbar({
  filters,
  onChange,
  count,
  total,
  onExport,
  refreshing,
}: {
  filters: RosterFilters;
  onChange: (filters: RosterFilters) => void;
  count: number;
  total: number;
  refreshing: boolean;
  onExport?: () => void;
}) {
  // Typing before hydration would leave the visible query out of sync with the filters.
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const searchRef = useRef<HTMLInputElement>(null);
  const filterCount = [filters.role, filters.experience, filters.status, filters.account].filter(
    (v) => v !== 'all',
  ).length;
  const selects = (
    <>
      <FilterSelect
        label="Role"
        value={filters.role}
        options={{ all: 'All roles', ...roleLabels }}
        onChange={(role) => onChange({ ...filters, role: role as RosterFilters['role'] })}
      />
      <FilterSelect
        label="Experience"
        value={filters.experience ?? 'none'}
        options={{
          all: 'All experience',
          rookie: 'Rookie',
          veteran: 'Veteran',
          none: 'Not applicable',
        }}
        onChange={(experience) =>
          onChange({
            ...filters,
            experience: experience === 'none' ? null : (experience as RosterFilters['experience']),
          })
        }
      />
      {onExport && (
        <FilterSelect
          label="Membership status"
          value={filters.status}
          options={{ active: 'Active members', all: 'All members', removed: 'Removed members' }}
          onChange={(status) => onChange({ ...filters, status: status as RosterFilters['status'] })}
        />
      )}
      <FilterSelect
        label="Account status"
        value={filters.account}
        options={{ all: 'All accounts', enabled: 'Enabled', suspended: 'Suspended' }}
        onChange={(account) =>
          onChange({ ...filters, account: account as RosterFilters['account'] })
        }
      />
    </>
  );
  return (
    <div>
      <div className="flex items-center gap-1.5 @4xl:gap-2.5">
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={searchRef}
            id="roster-search"
            aria-label="Search members"
            type="search"
            placeholder="Search members"
            readOnly={!ready}
            value={filters.search}
            onChange={(event) => onChange({ ...filters, search: event.target.value })}
            className="h-9 pl-8 pointer-coarse:h-11 [&:has(+button)]:pr-8 pointer-coarse:[&:has(+button)]:pr-11 placeholder:text-xs md:text-sm [&::-webkit-search-cancel-button]:appearance-none"
          />
          {filters.search && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Clear search"
              className="absolute top-1/2 right-1.5 -translate-y-1/2 pointer-coarse:right-0 pointer-coarse:size-11"
              onClick={() => {
                onChange({ ...filters, search: '' });
                searchRef.current?.focus();
              }}
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="hidden gap-2.5 whitespace-nowrap @4xl:flex">{selects}</div>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="lg"
              className="text-xs @4xl:hidden"
              aria-label="Filters"
            >
              Filters{filterCount > 0 && ` · ${filterCount}`}{' '}
              <ChevronDown className="@max-xs:hidden" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="grid max-h-(--radix-popover-content-available-height) gap-3 overflow-y-auto"
            aria-label="Roster filters"
          >
            {selects}
          </PopoverContent>
        </Popover>
        {onExport && (
          <Button
            variant="outline"
            size="lg"
            className="size-9 px-0 text-xs @2xl:w-auto @2xl:px-3"
            aria-label="Export CSV"
            title="Export CSV"
            disabled={refreshing || !count}
            onClick={onExport}
          >
            <Download aria-hidden="true" />
            <span className="hidden @2xl:inline">Export CSV</span>
          </Button>
        )}
      </div>
      <div className="flex h-7 items-center justify-between text-xs text-muted-foreground">
        <p role="status">
          Showing {count} of {total} members
        </p>
        <Button
          variant="link"
          size="xs"
          className="text-yeti-blue"
          onClick={() => onChange(defaultRosterFilters)}
        >
          Reset filters
        </Button>
      </div>
    </div>
  );
}

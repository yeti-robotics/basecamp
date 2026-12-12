import { TEAM_TIME_ZONE } from '@/lib/team-time-zone';

const zones = ['UTC', ...Intl.supportedValuesOf('timeZone')];

export function EventTimeZone({
  value,
  onChange,
}: {
  value: string;
  onChange: (zone: string) => void;
}) {
  return (
    <label className="grid min-w-0 gap-2 text-sm font-medium">
      Event time zone
      <select
        className="h-9 w-full rounded-md border bg-background px-2"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value={TEAM_TIME_ZONE}>Team default ({TEAM_TIME_ZONE})</option>
        {value !== TEAM_TIME_ZONE && !zones.includes(value) && (
          <option value={value}>{value}</option>
        )}
        {zones
          .filter((zone) => zone !== TEAM_TIME_ZONE)
          .map((zone) => (
            <option key={zone} value={zone}>
              {zone.replaceAll('_', ' ')}
            </option>
          ))}
      </select>
    </label>
  );
}

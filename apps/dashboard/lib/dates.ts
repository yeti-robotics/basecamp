const dateOnlyLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

export function formatDateOnly(value: string) {
  return dateOnlyLabel.format(new Date(`${value}T12:00:00.000Z`));
}

export function toLocalDateTimeInput(iso: string, precision = 16) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, precision);
}

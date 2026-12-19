export const TEAM_TIME_ZONE = 'America/New_York';
export const teamZoneLabel = (zone: string) => (zone === 'America/New_York' ? 'ET' : zone);

// Each display format keeps one formatter per team or venue zone, shared across renders.
export function dateFormatterByZone(
  locale: string,
  options: Omit<Intl.DateTimeFormatOptions, 'timeZone'> = {},
) {
  const formatters = new Map<string, Intl.DateTimeFormat>();
  return function formatterForZone(timeZone: string) {
    let formatter = formatters.get(timeZone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone });
      formatters.set(timeZone, formatter);
    }
    return formatter;
  };
}

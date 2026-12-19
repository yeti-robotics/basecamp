# Dates and time zones

Basecamp uses the team's IANA time zone for scheduling, attendance days, season boundaries and reports. A browser in a different time zone should show the same times as a browser at the team facility.

## Choosing a representation

| Meaning | Storage | API and UI |
| --- | --- | --- |
| Instant, such as a check-in or event start | PostgreSQL `timestamptz` using Drizzle `timestamp(name, { withTimezone: true })` | Accept ISO 8601 timestamps with an explicit offset or `Z`. Return UTC with `toISOString()`. |
| Calendar date, such as the first day of a season | PostgreSQL `date` | Keep `YYYY-MM-DD` through the whole round trip. |
| Recurring schedule | Local dates, clock times and the applicable IANA zone | Resolve each occurrence separately so a weekly 6 PM meeting stays at 6 PM across daylight saving changes. |
| Event time zone | Nullable `events.time_zone` | A null `timeZone` inherits the team setting. An IANA name overrides it for the event. |

PostgreSQL preserves the instant in a `timestamptz` column. It does not preserve the original zone name. Keep the zone separately when it carries meaning.

## Scheduling an away event

For a team based in New York, select `America/Chicago` for an event in Houston. Entering 9 AM on April 10, 2027 saves `2027-04-10T14:00:00.000Z`. The event appears at 9 AM in the calendar and opens at 9 AM when edited. The venue date determines its calendar cell. A midnight end excludes the following day. Team-wide reports still use the team zone.

Changing the zone in the form keeps the entered clock readings and recalculates the instants on save. Changing the team setting leaves saved instants intact. Events that inherit the team setting will display in the new zone.

## Implementation and review

- Team Admins set the IANA zone under **Administration → Team time zone**. The API reads `team_settings.time_zone` and defaults to `America/New_York` until a zone is saved. Server components use `getTeamTimeZone()` and client components use `useTeamTimeZone()`.
- Use [the dashboard date helpers](../apps/dashboard/lib/dates.ts) to populate and submit local inputs. Resolve the zone as `event.timeZone ?? teamZone`. Pass the original instant on edit to preserve seconds and repeated hours.
- Use [the API timestamp parser](../apps/api/src/instant.ts) for explicit instants and [the season helpers](../apps/api/src/seasons/season-timezone.ts) for local calendar boundaries. Compute the next local midnight from the next calendar date. A local day can span 23 or 25 hours.
- Reject skipped clock times. For a new entry in a repeated hour, use the earlier occurrence. Preserve the original instant when the user leaves an existing time unchanged.
- Test a browser outside the team zone, a venue across a date boundary, and both daylight saving transitions. Check that saving and reopening preserves the intended time.

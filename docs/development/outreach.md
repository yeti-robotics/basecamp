# Outreach workflow

Basecamp shares one event with the team calendar and records registration separately from participation. Polar Edge tracks hours by person and event. Basecamp uses stable member IDs and season IDs to preserve that history.

## Review order

1. Add calendar-backed opportunities, registration and participant management.
2. Approve and correct attendance credit, then expose history and reports.
3. Add the responsive Outreach dashboard and exercise the complete workflow in Chromium.

The branches are stacked. Review each PR against its stated base and land the dependency before retargeting the next PR to main.

## Registration rules

- Active mentors and Team Admins in the current season may manage outreach. Choose an active mentor or Team Admin as the supervising adult.
- Active Students and Student Leaders may register for scheduled opportunities in their current season until the deadline. They may withdraw until the event starts. Staff may manage registrations until the start, including after the signup deadline, within the same capacity limit.
- Capacity is positive. The API serializes registration, withdrawal, capacity edits and cancellation with the roster authorization lock. A member has one registration per event, with a withdrawal timestamp when applicable.
- Cancelled events and older registrations remain available for history. Existing calendar-only events retain their original settings and records.
- Registration changes never create attendance credit.

## Verification

Run `pnpm lint`, `pnpm check-types`, `pnpm test`, `pnpm build`, `pnpm coverage:new`, and `pnpm test:e2e` at the repository root. The browser runner applies the versioned migrations to its own disposable PostgreSQL container. The registration regression covers role permissions, simultaneous requests for the final spot, retry, withdrawal, calendar visibility, and cancellation.

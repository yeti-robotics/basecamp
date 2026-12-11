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

## Crediting and reporting

An active staff member enters the actual start and end within the scheduled window after the opportunity ends. The participant must have a registration that was not withdrawn. An approval creates a closed outreach attendance record. Repeating the same approval returns that record. A correction updates it and records the old and new values with the actor and reason in Attendance history. Registered participants with no approval keep zero credit. Existing outreach hours remain in the dashboard calculation, with 50 hours for Rookies and 100 for Veterans when the season has no explicit outreach requirement.

The participant report is per opportunity and includes registration, withdrawal and approved time. Staff can retrieve it for earlier seasons. Approved hours are protected from general Attendance edits and may be corrected in Outreach.

## First use

1. Sign in as an active mentor or Team Admin. Open Outreach, create an opportunity within the current season, and select a supervisor, capacity, and deadline. Confirm that it appears in Events.
2. Sign in as a Student on a phone. Sign up, check the remaining spots, and withdraw. The student's credited hours stay the same through both actions.
3. After the opportunity ends, open Participants, approve the actual times with a reason, then confirm the student's hours in Outreach and on the dashboard. Correct the entry if needed, inspect Credit history, and download the participation CSV.

# Recurring outreach

Use **Outreach → Programs** for a school club or a team YETI mentors. Keep using **Create opportunity** for a standalone event.

## Find a session

For students, **Upcoming** shows personal swap requests first. Expand **My commitments** to review dates you’re signed up for or request a replacement. **Open opportunities** lists current-season dates with space and time left to register. The count on Upcoming includes each open date or incoming swap date once.

Select **Show all upcoming events** to see the full schedule, including full dates, closed registration and previous swap decisions. Mentors and admins see the full schedule by default.

## Set up a program

1. As an active mentor or Team Admin, select **New program**. Record the school or partner. For team mentorship, enter the FIRST program and team number so the team counts toward season impact.
2. Under **Roster**, add regular volunteers and their effective dates. Regulars are enrolled for applicable upcoming sessions. Substitutes do not reserve a spot. You can also add members after publishing a schedule. If a session is full, the roster change fails as a whole.
3. Under **Schedule**, choose **Add schedule**. Use a single date for an ad hoc visit or repeat weekly or every other week. Dates must be in the current season. Enter times in the team’s configured time zone and add school breaks. Preview the dates before publishing.
4. Use **Manage session** to change a single date, that date and following sessions, or the upcoming series. An individual edit keeps the session's signups and protects that date from edits made to other dates in the series. Check the affected count before cancelling.

## Change coverage

Students can select several dates and see whether each signup succeeded. For an existing commitment, use **Request swap** and choose a replacement. The original volunteer stays on the roll until the named replacement accepts. A swap transfers only that session. Requests close when the session starts, even if ordinary signup closed earlier.

For a program that requires training, uncheck **Allow volunteer swaps** in **New program** or **Edit program**. This applies to every session in the program. Pending offers expire and the original commitments stay on the roster. Open spots are still available through regular signup.

Ending roster membership stops automatic enrollment in newly published sessions. Existing signups remain commitments. Pause or archive a program to stop adding schedules and volunteers. Cancel any published sessions that will no longer happen.

## Take attendance

Open **Take attendance** on a program card, or use **Attendance** and check the session date. Staff can record attendance once a session starts. Leave unknown outcomes unmarked. Use **Mark all present** for a full group, then mark absences or excused absences and add any substitutes. Save the roll.

After the session ends, confirm actual times and choose **Save and approve hours** to credit present volunteers. An absence or excused absence earns zero outreach hours. Correcting an existing mark requires a reason. Changing a credited volunteer to absent reverses their hours and preserves the audit history. If another mentor saved first, reload the sheet before making changes.

## Read the reports

- The program directory summarizes the current season. A school is identified by its partner name, ignoring case and surrounding spaces. Use consistent spelling. A team is identified by FIRST program and number.
- Set **People reached** in **New program** or **Edit program**. Enter one number for the whole program. Leave it blank if unknown. Check **Session held** each week. A program reaching 14 people across eight sessions contributes 14 to the season total once its first session is confirmed. Editing the program replaces the count for the entire program. A person involved in two separate programs can count once in each.
- The attendance matrix and monthly rates count present marks divided by present plus absent marks. Excused, unmarked, swapped-out and cancelled dates are excluded.
- Use **Export impact CSV** for session totals and notes. Approved hours come from actual credited times. Registration and attendance marks alone award no hours.

## Deployment and verification

Apply Drizzle migrations in order through `0020_outreach_program_swap_policy` before deploying the API and dashboard together. Existing credited registrations are backfilled as present. Other registrations remain unmarked. Published sessions are ordinary event records, so no background scheduler is required.

Run `pnpm test:e2e -g 'outreach'` from the repository root for the integrated [Chromium workflows](browser-tests.md).

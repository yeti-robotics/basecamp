# Missed sign-outs

Team Admins can change the rules in **Settings → Attendance → Missed sign-out credit**. The team starts with an 18-hour minimum (1,080 minutes) and 90 minutes of fixed credit. Changes apply to visits that are still open. They leave closed visits unchanged.

A sign-out is missing when the date has changed in the team time zone **and** the elapsed time exceeds the minimum. With the default settings, a 9 AM sign-in stays active through 9 PM and until exactly 3 AM the next day on a normal night. After 3 AM, it is marked as missing. Crossing midnight alone does not close a visit.

The next sign-in closes a missing visit and opens a new one in the same transaction. A sign-out closes only the previous visit. Members and mentors use the same automatic credit. The history records who triggered it, the action, the rule and the resulting end time. A mentor who knows the actual departure time can correct the end time and provide a reason.

## Choosing the credit method

- **Fixed minutes** gives the same duration for each missing sign-out. Enter a positive whole number no greater than the minimum elapsed minutes. The minimum can be 1 to 1,440 minutes.
- **Percentage of scheduled meeting** uses 1% to 100% of the full scheduled duration, capped at the elapsed visit time. For instance, 60% of a three-hour meeting gives 108 minutes. Credit starts at the recorded arrival.
- **Fallback credit minutes** applies when percentage mode cannot find a matching meeting. An unlinked early arrival before a meeting starts uses the fallback. The fallback follows the same limits as fixed minutes.

An explicitly linked meeting takes priority. Otherwise the arrival must fall at or after the scheduled start and before the end. If meetings overlap, the latest start wins, then the highest event ID. Cancelled meetings and outreach events cannot supply a scheduled meeting duration.

An open visit earns no hours until closed. For meeting counts, an open visit or an automatic estimate can count for only its matching meeting. A verified interval can cover more than one meeting.

## Missed sign-ins

A checkout without an open visit creates no credit. In **Attendance → Add record**, an attendance manager can enter the verified start and end times and a reason.

## Rollout

Apply migration `0036_attendance_credit_rules.sql` through the normal API migration process before deploying the updated API and dashboard. The migration does not infer which historical checkouts were estimates.

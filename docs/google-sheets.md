# Attendance in Google Sheets

A Team Admin can export attendance into one team-owned spreadsheet. Each season gets a tab named for the season. Keep reports, formulas, notes and charts on separate tabs. Basecamp refreshes the season tabs and never imports edits from Sheets.

## Connect a spreadsheet

1. Enable the Google Sheets API in the team's Google Cloud project. Create a dedicated service account and download a JSON key for it. It needs no Google Cloud project role.
2. Create a spreadsheet and share it with the service account's `client_email` as **Editor**. Restrict sharing to people who may see the entire team's attendance, including prior seasons. Google controls spreadsheet access independently of Basecamp. Choose a spreadsheet without existing tabs named for seasons.
3. In **Administration → Integrations → Google**, select the JSON file and enter the spreadsheet URL. **Test connection** checks write access using a temporary tab. Saving a new destination queues an export of all seasons, even if daily sync is off.
4. Check the last successful run and row count. Confirm the season tabs in Sheets before building reports. Keep the JSON key out of source control. Basecamp encrypts the saved credentials with the installation's existing `BASECAMP_ENCRYPTION_KEY`. No Google environment variables or API restart are needed.

## Refresh and recovery

- **Sync now** refreshes the current season immediately, even when automatic sync is off. Select a specific season to refresh earlier corrections. If a correction moves a check-in between seasons, refresh both affected seasons.
- When enabled, the NestJS API checks once a minute for the first run at or after 3 AM in the team time zone. It refreshes the current season and makes a final pass over seasons that ended since the last successful automatic export or backfill. The API must be running to publish. It picks up queued work after a restart.
- The time and record count describe the last successful publication across the selected tabs, excluding headers. If an export fails, check the error and spreadsheet permissions. Retry the affected seasons or all seasons. If a personal tab has a season's name, rename the personal tab first.
- To rotate credentials, use a key from the same Google Cloud project so the new credentials can see the metadata identifying managed tabs. Share the spreadsheet with the new service account if necessary, replace the key in Basecamp, verify a sync and revoke the old key in Google Cloud. **Disconnect** removes the saved connection and stops future exports. Previously exported data stays in Google Sheets. Remove the service account's spreadsheet access in Google when retiring the integration.

## Rows

Season tabs contain meeting attendance, including manual entries without events. Outreach events and credits are excluded. The team-local check-in date determines the season. Check-ins outside all season dates have no destination tab.

The columns are **Member Name**, **Event**, **Date**, **Check In**, **Check Out**, **Session Open** and **Edited**. Member Name uses the roster name and stays blank if no name is on file. Dates and times use the team time zone. Open sessions have a blank check-out. Session Open and Edited are booleans.

When upgrading from the twelve-column layout, use **Sync all seasons** to refresh historical tabs too. Review formulas that reference the previous column positions.

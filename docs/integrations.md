# Service integrations

A Team Admin can create an integration under **Integrations → Service tokens**. Choose the smallest scope set needed and store the secret when it appears. Only its SHA-256 digest is persisted. Rotating a token invalidates the previous secret and retains record ownership. Revocation ends access. A new integration does not inherit another integration’s records. Check the integration ID before adopting existing records.

The machine endpoints live on the internal API. Send an Authorization header with the Bearer token. Keep the service on the internal network and use TLS for traffic across networks. Browser cookies cannot authorize imports.

| Method and route | Scope | Purpose |
| --- | --- | --- |
| GET /api/imports/catalog | outreach:programs:read | Current season, local dates, zone and active programs |
| POST /api/imports/resolve | members:resolve | Resolve up to 1,000 Discord IDs in discordIds to active season members in matched |
| GET /api/imports/outreach | outreach:read | Last accepted snapshots owned by this integration for this season |
| PUT /api/imports/outreach | outreach:import | Apply one event and its supplied credits atomically |
| POST /api/imports/report | Any active token | Report status and aggregate counts for this integration |

See [contracts](../packages/contracts/integrations.ts) for the payloads. Member credits require members:resolve. Assigning a program requires outreach:programs:read. Providing engagements requires outreach:impact. An omitted engagement count retains the existing value, while an explicit null clears it. Program unique reach is managed separately. Students, Student Leaders, Mentors and Team Admins can receive imported credit while they have active season memberships and usable linked accounts. Staff credit records participation for reporting. Student eligibility goals apply only to students.

A read result with `conflict: true` indicates a local event or attendance change. Hold that event for review even if its source data is unchanged.

Keep externalId stable and supply a distinct UUID for each source contribution. Aggregate contributions in seconds per member and event. Retrying the same payload is safe. Omitted credits are preserved. A conflict returns HTTP 409 and rolls back that event. Check the original data and local edits before retrying. Existing manual events, deletions, ownership transfers and replacing source IDs require operator review. Do not use a new integration to work around conflicts.

Submit only aggregate, non-sensitive text in reports. Last success and status reflect client reports. A client that cannot reach the API cannot update them. Monitor the age of the last report separately.

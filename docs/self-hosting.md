# Self-hosting

## Configure and build

- [ ] Select an exact reviewed commit. Use the [runtime versions for that checkout](../README.md#run-basecamp-locally), then run `pnpm install --frozen-lockfile`.
- [ ] Provision PostgreSQL 17 with a persistent volume, restricted network access, and a dedicated application account. The repository Compose file uses development credentials and publishes PostgreSQL to the host.
- [ ] Use [the API environment example](../apps/api/.env.example) to configure the database URL, team time zone and encryption key. Set `BETTER_AUTH_URL` to the public HTTPS dashboard origin and register that origin plus `/api/auth/callback/discord` as the redirect URI in Discord.
- [ ] Supply the same `BASECAMP_TIME_ZONE` to the API and dashboard build. In a shared checkout, the dashboard also reads this value from `apps/api/.env.local` or `apps/api/.env`. Rebuild the dashboard whenever the team zone changes.
- [ ] Store the database credentials, Better Auth secret, facility display password, display session secret, and Base32 attendance seed in restricted service configuration. Generate independent secrets and keep the attendance display inside the facility. Web attendance works with the bot disabled. Even with the bot off, provision and back up `BOT_SETTINGS_ENCRYPTION_KEY` separately from PostgreSQL. [Bot configuration](../apps/api/README.md#discord-bot)
- [ ] Set the dashboard's `API_INTERNAL_URL` in `apps/dashboard/.env.local` before `pnpm build` so Next.js builds its rewrites against the correct internal API origin. Next serves authentication, facility display, and other API routes on the dashboard origin so browser cookies stay on that origin. Deploy both applications from the same build. Route public HTTPS traffic to the dashboard and keep the API port private. Configure `ATTENDANCE_TRUSTED_PROXY` only for a verified proxy path that strips client-supplied forwarding headers.

## Migrate, start, and recover

- [ ] Rehearse on staging with a disposable database. Run `pnpm lint`, `pnpm check-types`, `pnpm test`, `pnpm build`, `pnpm coverage:new`, and `pnpm test:e2e` on the integrated release candidate.
- [ ] Pause writes before the release and take an encrypted PostgreSQL backup using `pg_dump --format=custom`. Record the deployed commit and database version. Rehearse restoring with `pg_restore --exit-on-error` into a fresh isolated database, then verify seasons, roster, attendance and audit history.
- [ ] Run versioned migrations once with `pnpm --filter api db:migrate` using the intended database URL.
- [ ] When applying `0028_discord_server` for the first time, initialize the server on both fresh and existing databases before starting the API. Export the intended `DATABASE_URL` and run `node apps/api/scripts/set-discord-server.ts <server-id>`. For an upgrade, use the previous Discord server ID. Both admission rules block sign-in until this step is complete.
- [ ] When first applying `0029_discord_oauth`, [provision the encrypted OAuth pair](../apps/api/README.md#discord-oauth-rotation-and-recovery) before startup. On upgrades, supply the existing client ID and secret. The API no longer reads them from the environment.
- [ ] Start the API with `pnpm --filter api start:prod` and the dashboard with `pnpm --filter web start` under a service supervisor.
- [ ] Check the private API `GET /health` for liveness and the public dashboard `/auth` over HTTPS. Verify database connectivity and schema readiness by signing in and loading a real season roster in staging.
- [ ] For a new installation, set `BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS` to the designated operator's Discord ID for first-season setup. For recovery, back up the database, verify the intended database URL and target user and season IDs, then follow the [Team Admin recovery steps](../apps/api/README.md#recover-team-admin-access). Confirm access through a new session and inspect the recovery audit row.
- [ ] If release verification fails, pause writes and redeploy the previous paired API and dashboard artifacts when the migrated schema supports them. If it does not, restore the pre-release backup into a fresh database, verify it, then point the previous release at that database. Reconcile any writes made since the backup before reopening.

- [ ] Rehearse [OAuth rotation and operator recovery](../apps/api/README.md#discord-oauth-rotation-and-recovery) in staging. Drain and restart every API instance. Verify a fresh admin login and revocation of old sessions.

## Choose an admission rule

- [ ] Apply migrations through `0029_discord_oauth` with the normal migration command above. Deploy the matching API and dashboard together before changing the rule.
- [ ] After first-admin setup, open **Administration → Admission settings**. Keep **Discord server membership** or choose **Invitation only**. Both use Discord OAuth. Change the server under **Administration → Discord**. Verify a second admin can sign back in after other sessions end.
- [ ] Coordinate the change with members. Saving a different rule signs out other sessions and clears pending invitations. In invitation mode, invite other Team Admins and members by Discord user ID. Confirm a second Team Admin can sign in before changing the first admin’s assignment. [Invitation and recovery details](../apps/api/README.md#admission-settings)
- [ ] Before rolling back to a version without invitation support, restore server membership admission and verify admin access. Older API versions cannot enforce an invitation policy.

## First meeting smoke test

- [ ] With the bot disabled, use an admitted student’s phone to sign in through Discord, save and edit a preferred name, and confirm the student sees the dashboard and Calendar. Confirm a new student is an active Rookie and a returning eligible Rookie advances to Veteran.
- [ ] Have a Team Admin confirm the active season, search and filter the roster, then create, edit and cancel a practice meeting. Verify the calendar date and the team's configured local time from a student account.
- [ ] Unlock the facility display. Have a student use the dashboard to check in with a current code, reload, and check out later. Confirm duplicate submissions do not create extra sessions and compare attendance hours and goal progress with elapsed time.
- [ ] In staging, confirm a mentor can add and correct attendance, record an excused absence, inspect audit history, and export matching records. Confirm a student cannot access those actions, a removed member cannot record attendance, and a suspended account loses access.

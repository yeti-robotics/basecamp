# Self-hosted MVP checklist

## Configure and build

- [ ] Select an exact reviewed commit. Install Node.js 20.19 or newer and pnpm 12.10.0, then run `pnpm install --frozen-lockfile`.
- [ ] Provision PostgreSQL 17 with a persistent volume, restricted network access, and a dedicated application account. The repository Compose file uses development credentials and publishes PostgreSQL to the host.
- [ ] Use [the API environment example](../../apps/api/.env.example) to configure the database URL, team time zone, Discord OAuth client ID, client secret and guild ID. Set `BETTER_AUTH_URL` to the public HTTPS dashboard origin and register that origin plus `/api/auth/callback/discord` as the redirect URI in Discord.
- [ ] Store the database credentials, Better Auth secret, Discord client secret, facility display password, display session secret, and Base32 attendance seed in restricted service configuration. Generate independent secrets and keep the attendance display inside the facility. Leave the interactive bot disabled in Settings.
- [ ] Set the dashboard's `API_INTERNAL_URL` in `apps/dashboard/.env.local` before `pnpm build` so Next.js builds its rewrites against the correct internal API origin. Deploy both applications from the same build. Route public HTTPS traffic to the dashboard and keep the API port private. Configure `ATTENDANCE_TRUSTED_PROXY` only for a verified proxy path that strips client-supplied forwarding headers.

## Migrate, start, and recover

- [ ] Rehearse on staging with a disposable database. Run `pnpm lint`, `pnpm check-types`, `pnpm test`, `pnpm build`, `pnpm coverage:new`, and `pnpm test:e2e` on the integrated release candidate.
- [ ] Pause writes before the release and take an encrypted PostgreSQL backup using `pg_dump --format=custom`. Record the deployed commit and database version. Rehearse restoring with `pg_restore --exit-on-error` into a fresh isolated database, then verify seasons, roster, attendance and audit history.
- [ ] Run versioned migrations once with `pnpm --filter api db:migrate` using the intended database URL. Start the API with `pnpm --filter api start:prod` and the dashboard with `pnpm --filter web start` under a service supervisor.
- [ ] Check the private API `GET /health` for liveness and the public dashboard `/auth` over HTTPS. Verify database connectivity and schema readiness by signing in and loading a real season roster in staging.
- [ ] For a new installation, set `BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS` to the designated operator's Discord ID for first-season setup. For recovery, back up the database, verify the target local user and current season IDs, then run `pnpm --filter api exec node scripts/recover-admin.mjs <userId> <seasonId>` with the intended database URL. Confirm access through a new session and inspect the recovery audit row.
- [ ] If release verification fails, pause writes and redeploy the previous paired API and dashboard artifacts when the migrated schema supports them. If it does not, restore the pre-release backup into a fresh database, verify it, then point the previous release at that database. Reconcile any writes made since the backup before reopening.

## First meeting

- [ ] With the bot disabled, use a student phone to sign in through Discord, save and edit a preferred name, and confirm the student sees the dashboard and Events calendar. Confirm a new student is an active Rookie and a returning eligible Rookie advances to Veteran.
- [ ] Have a Team Admin confirm the active season, search and filter the roster, then create, edit and cancel a practice meeting. Verify the calendar date and Eastern time from a student account.
- [ ] Unlock the facility display. Have a student check in with a current code, reload, and check out later. Confirm duplicate submissions do not create extra sessions and compare attendance hours and goal progress with elapsed time.
- [ ] In staging, confirm a mentor can add and correct attendance, record an excused absence, inspect audit history, and export matching records. Confirm a student cannot access those actions, a removed member cannot record attendance, and a suspended account loses access.

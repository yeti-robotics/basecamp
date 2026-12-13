# Basecamp

Basecamp is a self-hosted platform for FRC team operations. Students can check in and out at the facility, track their hours, see the team calendar, and sign up for outreach. Mentors can manage attendance and outreach credit. Team Admins manage seasons, rosters, and installation settings. Each installation serves one team, which hosts and owns its data. YETI is the first installation.

The [Next.js dashboard](apps/dashboard) talks to the [NestJS API](apps/api), which handles sign-in, permissions, and PostgreSQL access through Drizzle. pnpm and Turborepo run both apps and build their shared packages.

## Run with Docker

Follow the [Compose setup and recovery guide](docs/self-hosting.md#docker-compose) to run the dashboard, API and PostgreSQL together. Only the dashboard publishes a port. Compose reads settings from `apps/api/.env.local`. The local workflow below runs only PostgreSQL in Docker.

## Run Basecamp locally

Install Git, Node.js 26, the pnpm version pinned in [package.json](package.json), and Docker with Compose. You'll need a Discord application you can configure and an account in the Discord server you'll use for initial setup. The secret generation examples use OpenSSL and Python 3.

```sh
git clone https://github.com/yeti-robotics/basecamp.git
cd basecamp
pnpm install --frozen-lockfile
```

### Configure the apps

If you already have app environment files, update them in place. The API supports both `.env.local` and `.env`. Keep these files out of Git.

```sh
if [ ! -e apps/api/.env.local ] && [ ! -e apps/api/.env ]; then
  cp apps/api/.env.example apps/api/.env.local
fi
if [ ! -e apps/dashboard/.env.local ]; then
  cp apps/dashboard/.env.example apps/dashboard/.env.local
fi
```

For the included Postgres service, keep the example `DATABASE_URL`. Keep `BETTER_AUTH_URL=http://localhost:3000` and `API_INTERNAL_URL=http://localhost:8000`. Set `BASECAMP_TIME_ZONE` to the team's IANA time zone.

The dashboard reads `BASECAMP_TIME_ZONE` at build time from the environment or the local API configuration. Rebuild it after changing that setting. Seasons and reports use the team calendar. For an away event, select the venue’s IANA time zone before entering its local start and end times. The calendar places it on the venue date.

PostgreSQL stores instants as `timestamptz`. Send ISO 8601 timestamps with an explicit offset to the API. Responses use UTC. Calendar dates such as season boundaries remain `YYYY-MM-DD`. During a daylight saving change, skipped times are rejected and repeated times use the earlier occurrence. See the [date and time zone convention](docs/time-zones.md).

In your Discord application's OAuth2 settings, register `http://localhost:3000/api/auth/callback/discord` as a redirect. Have the application’s client ID and secret ready for the initial database setup. With Discord Developer Mode on, copy your test server’s ID for the one-time setup command below. The first Team Admin must belong to that server. Discord remains the only sign-in method under either admission rule. OAuth sign-in works with the interactive bot off.

Run `openssl rand -base64 32` twice to generate separate values for `BETTER_AUTH_SECRET` and `BASECAMP_ENCRYPTION_KEY`. Back up the encryption key separately from the database. Set the display password in Settings → Attendance after startup. Generate a seed and put the output in `ATTENDANCE_TOTP_SECRET`. [API configuration](apps/api/README.md)

```sh
python3 -c 'import base64,secrets; print(base64.b32encode(secrets.token_bytes(20)).decode().rstrip("="))'
```

### Start the apps and seed a demo roster

```sh
docker compose up -d postgres
pnpm --filter api db:migrate
# After first applying 0028, initialize the server. Use the previous ID on upgrades.
node --env-file=apps/api/.env.local apps/api/scripts/set-discord-server.ts '<server-id>'
# Supply the client ID as an argument and enter the secret at the hidden prompt.
python3 -c 'import getpass; print(getpass.getpass("Discord client secret: "))' | node --env-file=apps/api/.env.local apps/api/scripts/recover-discord-oauth.ts set '<client-id>'
pnpm dev
```

If your API configuration is in `.env`, adjust both file paths. Run each setup command once when its migration first applies, including on existing databases. For 0029, use the existing OAuth client ID and secret on upgrades. Running `set` again replaces the credentials and signs everyone out. For routine changes, use **Administration → Discord → Sign-in**. See [rotation and recovery](apps/api/README.md#discord-oauth-rotation-and-recovery).

If the migration runs before Postgres is ready, check with `docker compose exec postgres pg_isready -U basecamp -d basecamp` and retry. Apply pending migrations after pulling changes that include new ones. Check which database your checkout uses before running migrations. [Worktree database setup](docs/worktrees.md#running-multiple-worktrees)

Open [the dashboard](http://localhost:3000) and sign in with your test Discord account. From the repository root, run `pnpm db:seed` to populate the current roster with 24 fictional members. On a fresh database, the command also creates a season that includes today.

If your test account needs Team Admin access to try management actions, copy its Discord user ID and pass it to the seeder after signing in.

```sh
pnpm db:seed --admin-discord-id '<discord-user-id>'
```

Open **Roster** to search, filter, and manage the demo members. Use the plain seed command if you already have the access you need. You can rerun it after migrations or when a new season starts. [Seed command details](apps/api/README.md#database-maintenance)

### Choose who can sign in

New installations require membership in the configured Discord server. Change the server under **Administration → Discord**, where you can also manage the optional bot. A Team Admin can open **Administration → Admission settings** and select **Invitation only** to admit people outside that server. Changing the rule signs out other sessions and clears pending invitations. Review [admission settings](apps/api/README.md#admission-settings) before switching, then [invite members](docs/roster/README.md#invite-someone-to-the-team).

### Manage competition eligibility

Team Admins can open **Seasons** to edit outreach hours and attendance percentages for the current or an upcoming season. Disable a rule to exclude it from eligibility. New seasons copy the previous season’s settings when created. If someone else saves a change while you edit, reload and review their changes before trying again.

Students see their progress on the dashboard. Basecamp checks attendance before rounding hours for display. On the current **Roster**, Team Admins can review a student’s results, record an override with a reason, or restore calculated eligibility. Use **Edit member → Leader at season start** to correct an initial assignment. Leave it unchecked for a midseason promotion. [How eligibility is calculated](CONTEXT.md#competition-eligibility)

### View as a roster member locally

Sign in with the maintainer’s Discord account so Basecamp creates the user. In your **local** database, approve that account by its Basecamp user ID. The maintainer also needs current Mentor or Team Admin access to open the roster.

```sql
UPDATE "user" SET role = 'local_maintainer'
WHERE id = '<Basecamp user ID>' AND (role IS NULL OR role = 'user');
```

Set `BASECAMP_LOCAL_IMPERSONATION=true` in `apps/api/.env.local` and restart the API. The feature requires a loopback `BETTER_AUTH_URL` and is disabled under `NODE_ENV=production`. Open the member’s **…** menu in the current roster and choose **View as user**, then **Stop impersonating** in the banner to return to your account. To remove a maintainer’s approval, reset their `local_maintainer` role to `user` in the local database. Sessions already started last until stopped or expired. Better Auth expires them after one hour.

## Develop and deploy

- Run `pnpm lint`, `pnpm check-types`, and `pnpm test` before opening a PR. Use `pnpm build` to build the apps and `pnpm format` to apply Biome formatting.
- Use [Browser tests](docs/browser-tests.md) for user workflows and [Worktrees](docs/worktrees.md) for concurrent local checkouts.
- See [Domain context](CONTEXT.md) for product terms and [Self-hosting](docs/self-hosting.md) for deployment, backup, and recovery.

Private repository. All rights reserved.

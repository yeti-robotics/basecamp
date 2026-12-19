# Self-hosting

For a fresh Portainer installation with published images, follow the [Portainer guide](portainer/README.md).

## Docker Compose

Run commands from the repository root with Docker Compose v2.23.1 or later for inline configuration. PostgreSQL initialization is embedded in the Compose file and requires no host SQL file. The production stack uses its own PostgreSQL volume. The default `docker-compose.yaml` remains for local database development.

### First start

1. Copy [the API example](../apps/api/.env.example) to `apps/api/.env.local` if it does not already exist. Restrict access to this file. Compose reads it with `--env-file` and selects the variables each service needs. No dashboard environment file is required.
2. Set `POSTGRES_PASSWORD` with `openssl rand -hex 32`. Compose builds the internal connection URL using this hexadecimal password and the `postgres` service. The local `DATABASE_URL` is ignored. On first initialization, the `basecamp` role owns the application database and the `postgres` superuser has only local socket access. The health check connects over TCP as the application role and executes a query with the configured password.
3. Set `BETTER_AUTH_SECRET` and `BASECAMP_ENCRYPTION_KEY` using separate runs of `openssl rand -base64 32`. Back up the encryption key separately from the database. Set `BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS` to the Discord ID of the admitted operator who will create the first season.
4. Set `BETTER_AUTH_URL` to the public dashboard origin. Register that origin plus `/api/auth/callback/discord` with Discord. Place an HTTPS reverse proxy on the host in front of `127.0.0.1:3000` or your chosen `DASHBOARD_PORT`. The API and PostgreSQL stay on the Compose network. Replace untrusted forwarding headers at the proxy and set `X-Forwarded-For` to the actual client address. Keep the dashboard port restricted to this proxy.

Define this shell function in each new terminal. Check for exported variables that would override values in the file.

```sh
basecamp_compose() {
  docker compose --env-file apps/api/.env.local -f docker-compose.prod.yaml "$@"
}
basecamp_compose build
basecamp_compose up -d --wait postgres
docker network inspect basecamp-production_default --format '{{range .IPAM.Config}}{{println .Subnet}}{{end}}'
```

Set `ATTENDANCE_TRUSTED_PROXY` in `apps/api/.env.local` before starting the API. This setting covers both Better Auth and attendance. Use the printed Compose subnet only if the network is exclusive to trusted services. Otherwise use the dashboard's stable internal IP. Recheck the address after network recreation.

```sh
basecamp_compose run --rm --no-deps -T api node --import ./scripts/migrate.ts scripts/set-discord-server.ts '<server-id>'
python3 -c 'import getpass; print(getpass.getpass("Discord client secret: "))' | basecamp_compose run --rm --no-deps -T api node scripts/recover-discord-oauth.ts set '<client-id>'
basecamp_compose up -d --wait
basecamp_compose ps
```

The first command applies migrations before saving the server ID. The CLI reads the OAuth secret from standard input. Keep `-T` so Docker does not allocate a terminal. Sign in, create the first season, then clear the bootstrap IDs and run `basecamp_compose up -d --wait` again.

### Updates and recovery

The API container applies pending migrations before listening on every start. If migration fails, the API exits. Check `basecamp_compose logs api` for details.

- For an update, back up PostgreSQL, build both images, stop the dashboard and API, then start the services with `basecamp_compose up -d --wait`. Do not repeat the first-server or OAuth setup commands. The dashboard’s internal API origin is `http://api:8000` at build time and runtime.
- For [routine OAuth rotation](../apps/api/README.md#discord-oauth-rotation-and-recovery), stage the pair in the dashboard, run `basecamp_compose restart api`, then sign in as a Team Admin in a private window.
- If sign-in fails, run `basecamp_compose stop api` and keep PostgreSQL running. If the old secret works, run the discard command below. If it was revoked, repeat the hidden-prompt `set` command above with a working pair instead. Both changes revoke sessions. The one-off container works even when the API cannot boot.
- For [Team Admin recovery](../apps/api/README.md#recover-team-admin-access), use `basecamp_compose run --rm --no-deps -T api node scripts/recover-admin.mjs '<userId>' '<seasonId>'`.

```sh
basecamp_compose run --rm --no-deps -T api node scripts/recover-discord-oauth.ts discard-pending
basecamp_compose up -d --wait
```

Run `bash scripts/test-containers.sh --postgres-only` to verify fresh database setup, role privileges and rejection of an incorrect password. Run `bash scripts/test-containers.sh` for the full isolated smoke test with synthetic credentials. It cleans up its own Compose project and volume.

## Configure and build without containers

- [ ] Select an exact reviewed commit. Use the [runtime versions for that checkout](../README.md#run-basecamp-locally), then run `pnpm install --frozen-lockfile`.
- [ ] Provision PostgreSQL 17 with a persistent volume, restricted network access, and a dedicated application account. The repository Compose file uses development credentials and publishes PostgreSQL to the host.
- [ ] Use [the API environment example](../apps/api/.env.example) to configure the database URL and encryption key. Set `BETTER_AUTH_URL` to the public HTTPS dashboard origin and register that origin plus `/api/auth/callback/discord` as the redirect URI in Discord.
- [ ] After creating the first season, open **Administration → Team time zone** as a Team Admin and verify the time zone (default `America/New_York`). It is stored in PostgreSQL. Changes apply without rebuilding or restarting. Refresh open tabs to use the new zone.
- [ ] Store the database credentials, Better Auth secret and encryption key in restricted service configuration. Generate independent secrets and keep the attendance display inside the facility. Web attendance works with the bot disabled. Even with the bot off, provision and back up `BASECAMP_ENCRYPTION_KEY` separately from PostgreSQL. [Bot configuration](../apps/api/README.md#discord-bot)
- [ ] Set the dashboard's `API_INTERNAL_URL` in `apps/dashboard/.env.local` before `pnpm build` so Next.js builds its rewrites against the correct internal API origin. Next serves authentication, facility display, and other API routes on the dashboard origin so browser cookies stay on that origin. Deploy both applications from the same build. Route public HTTPS traffic to the dashboard and keep the API port private. Configure `ATTENDANCE_TRUSTED_PROXY` only for a verified proxy path that strips client-supplied forwarding headers.

## Google Sheets

After applying migration 0032, a Team Admin can [connect a spreadsheet and export attendance](google-sheets.md) from the dashboard.

## Public origin and privacy

- Use a canonical HTTPS origin such as `https://team.example.org` for `BETTER_AUTH_URL`. Leave out credentials, paths, query strings and fragments. The production image and `pnpm --filter api start:prod` set `NODE_ENV=production`. Set it explicitly if launching Node directly.
- Preserve the browser's Origin header. The API checks writes against the dashboard origin. Internal JSON calls from server actions can omit browser origin metadata. Redirect HTTP to HTTPS at the edge. The dashboard sends a one-year HSTS policy for its own host in production.
- Replace client-supplied forwarding headers at the edge. Configure `ATTENDANCE_TRUSTED_PROXY` with the verified proxy addresses or scoped CIDRs, separated by commas. Use `loopback` only for a same-host peer. With no setting, the API uses the direct peer address and clients behind one dashboard share authentication and display limits. Verify independent client addresses through the actual proxy chain before launch.
- Dashboard pages and proxied API responses request `noindex, nofollow`. Preserve `X-Robots-Tag` at the proxy and let search crawlers read the directive on public pages. A blanket robots.txt block can prevent crawlers from seeing it. Authentication remains necessary for private data.
- Generate independent secrets for Better Auth and settings encryption before the first sign-in. Back up both separately from PostgreSQL.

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
- [ ] After first-admin setup, open **Administration → Admission settings**. Keep **Discord server membership** or choose **Invitation only**. Both use Discord OAuth. Change the server under **Administration → Integrations → Discord**. Verify a second admin can sign back in after other sessions end.
- [ ] Coordinate the change with members. Saving a different rule signs out other sessions and clears pending invitations. In invitation mode, invite other Team Admins and members by Discord user ID. Confirm a second Team Admin can sign in before changing the first admin’s assignment. [Invitation and recovery details](../apps/api/README.md#admission-settings)
- [ ] Before rolling back to a version without invitation support, restore server membership admission and verify admin access. Older API versions cannot enforce an invitation policy.

## First meeting smoke test

- [ ] With the bot disabled, use an admitted student’s phone to sign in through Discord, save and edit a preferred name, and confirm the student sees the dashboard and Calendar. Confirm a new student is an active Rookie and a returning eligible Rookie advances to Veteran.
- [ ] Have a Team Admin confirm the active season, search and filter the roster, then create, edit and cancel a practice meeting. Verify the calendar date and the team's configured local time from a student account.
- [ ] Unlock the facility display. Have a student use the dashboard to check in with a current code, reload, and check out later. Confirm duplicate submissions do not create extra sessions and compare attendance hours and goal progress with elapsed time.
- [ ] In staging, confirm a mentor can add and correct attendance, record an excused absence, inspect audit history, and export matching records. Confirm a student cannot access those actions, a removed member cannot record attendance, and a suspended account loses access.

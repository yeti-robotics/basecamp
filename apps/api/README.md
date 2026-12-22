# Basecamp API

NestJS API for Basecamp authentication, the season roster, attendance, outreach, events, and Discord commands. See the [repository quickstart](../../README.md#run-basecamp-locally) to set up both apps.

For container deployments, see [Docker Compose](../../docs/self-hosting.md#docker-compose). The API image includes the migration and operator commands.

## Run locally

From the repository root, install dependencies and configure `apps/api/.env` as described below. Run the API through Turbo so its workspace packages build first:

```bash
pnpm install
pnpm dev --filter=api
```

For the Node debugger, run `pnpm exec turbo run dev:debug --filter=api`. To build and run the compiled API:

```bash
pnpm build --filter=api
pnpm --filter api start:prod
```

Run the API tests with `pnpm --filter api test` or `pnpm --filter api test:e2e`. Use `pnpm --filter api test:cov` for coverage.

## Database and authentication

The API owns the PostgreSQL connection pool, Better Auth, and database migrations. The API process creates one pool with a maximum of 10 connections, a 5-second connection timeout, and a 30-second idle timeout. The pool closes during Nest application shutdown, so the deployment's total possible connections are the per-process limit multiplied by the number of API instances.

Create `.env.local` from the [API environment example](.env.example). The API also reads `.env` as a fallback. The API validates its environment at startup. Set `DATABASE_URL` to a PostgreSQL URL, `BETTER_AUTH_SECRET` to a random value of at least 32 characters (for example, `openssl rand -base64 32`), `BETTER_AUTH_URL` to the public dashboard URL, and set `BASECAMP_ENCRYPTION_KEY` to a base64-encoded 32-byte key generated with `openssl rand -base64 32`. Keep the key separate from PostgreSQL. After migration, initialize the server once with `node --env-file=.env.local scripts/set-discord-server.ts <server-id>` from `apps/api`. Sign-in fails closed until the server is set. With the API stopped, rerun the command to correct a typo before any local users exist. After that, use the Discord page. Provision the encrypted OAuth credentials below before starting the API. Discord is the only sign-in provider. Basecamp identifies people by their linked Discord ID and never uses email to grant access or automatically link accounts.

The API port defaults to `8000`. Set the dashboard's `API_INTERNAL_URL` in `apps/dashboard/.env.local` to reach NestJS.

For application creation, guild installation, local command registration, and failure diagnostics, see the [local Discord bot setup guide](../../docs/discord-bot.md).

To establish the first Team Admin, set `BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS` to a comma-separated list of Discord user IDs for admitted mentors. The setting only grants first-admin setup authority while no Team Admin membership exists. After the first Team Admin membership is recorded, remove the setting; roster assignments then control all permissions.

Team Admins choose the IANA time zone in **Administration → Team time zone**. Season dates are local calendar dates, and API authorization selects the current season using this timezone.

See [domain context](../../CONTEXT.md) for enrollment, role, and access rules.

For a development database initialized before the key rename, keep the previous encryption key value in `BASECAMP_ENCRYPTION_KEY` to read the stored OAuth credentials. Re-enter any previously saved bot token and unlock facility displays again.

### Discord OAuth rotation and recovery

Better Auth encrypts member access and refresh tokens with key material derived from `BETTER_AUTH_SECRET` when it writes them. Back up this secret separately from the database. Changing it ends sessions and can make previously encrypted member tokens unreadable until the member signs in again.

The Discord app must have the dashboard origin plus `/api/auth/callback/discord` registered as a redirect URI. Basecamp stores the client ID and secret together in PostgreSQL using AES-256-GCM. The API requires a readable credential pair at startup. Only client IDs and loading status are returned to the dashboard.

**Routine rotation**

1. Keep your existing admin session open and verify operator access. In **Administration → Integrations → Discord → Sign-in**, keep the current client ID for a secret reset or enter the replacement app’s ID. Paste the new secret and select **Stage credentials**.
2. Drain old API processes and restart every API instance. The pending credentials are now used for new Discord sign-ins. A second rotation is blocked while one is pending.
3. Sign in as an active Team Admin in a private window. The first successful Team Admin sign-in with the pending pair confirms it automatically and revokes every other session. Ordinary members and impersonated sessions cannot confirm a rotation. Verify **Configured** on the Discord page from the new session.

**Initial setup and operator recovery**

Run from `apps/api` with the API stopped. Verify the target `DATABASE_URL` and `BASECAMP_ENCRYPTION_KEY`. The commands below load `.env.local`. Omit the flag when supplying both settings from the operator environment. Use a trusted terminal with shell tracing disabled. Pipe the secret from a secret manager or enter it at the hidden prompt.

- On first setup, if the previous secret has been revoked, or if you need to replace an unusable pair, install working credentials directly. This clears any pending change and bypasses the normal confirmation step.

```sh
python3 -c 'import getpass; print(getpass.getpass("Discord client secret: "))' | node --env-file=.env.local scripts/recover-discord-oauth.ts set '<client-id>'
```

- If the pending pair fails and the previously confirmed credentials still work, discard the pending change.

```sh
node --env-file=.env.local scripts/recover-discord-oauth.ts discard-pending
```

Both commands revoke existing sessions when they change the database. Restart all API instances and verify a fresh Team Admin sign-in. Operator actions are recorded in `discord_oauth_recovery_audit`. Staging and confirmation appear in the roster audit. A lost encryption key requires restoring the original key or provisioning credentials again with a new key and replacing any saved bot token.

### Discord server

A Team Admin can open **Administration → Integrations → Discord → Sign-in** and enter the server ID copied with Discord Developer Mode. Basecamp checks the admin’s linked account against the proposed server before saving. A change takes effect immediately, signs out all other sessions and clears previous server checks. It preserves the admission rule, pending invitations and accepted approvals. In invitation mode the server is used when switching back to server membership. The bot’s development command target remains independent.

### Admission settings

After first-season setup, open **Administration → Admission settings** as a Team Admin.

- **Discord server membership** checks the linked user's Discord membership during sign-in, account linking and new season enrollment. Verification requires the `guilds.members.read` scope and fails closed if Discord is unavailable. Basecamp checks the current token directly with Discord even when the saved scope list is missing or outdated. If Discord refuses the token, sign in again and grant membership access.
- **Invitation only** lets people outside the server join. Enter the person's Discord user ID and tell them to sign in within seven days. Basecamp sends no message. Revoke a pending invitation from the same page. Once accepted, approval belongs to the local user across seasons and policy changes. Use suspension to block an approved person across the installation.

Changing the rule immediately cancels pending invitations and ends every session except the one making the change. Switching to invitations approves the acting admin. Invite other users, including other admins, unless already approved. Switching back requires the acting admin to pass the server check. Other admins must sign in again before Basecamp counts them toward the last-admin safeguard. A confirmed membership denial removes the prior guild verification from that safeguard. An outage blocks verification and preserves the existing record. Discord membership can change after sign-in, so keep a second active Team Admin.

See the [invitation walkthrough](../../docs/roster/README.md#invite-someone-to-the-team). In invitation mode, sign in using the invited Discord identity. Linking another identity is disabled in this mode. A policy change takes effect without restarting the API or rebuilding the dashboard.

### Recover Team Admin access

Choose a user who can sign in under the current admission rule. Recovery does not issue an invitation or bypass Discord verification. If all Team Admin access is lost, an operator with database access can restore a known local account with the one-off recovery command below. It requires an explicit account ID and season ID, clears any account suspension, grants Team Admin for the selected season, and records an operator recovery audit entry. It reads `apps/api/.env` or an exported `DATABASE_URL`. If you keep local settings in `.env.local`, explicitly provide the intended `DATABASE_URL` before running it.

```bash
cd apps/api
node scripts/recover-admin.mjs '<userId>' '<seasonId>'
```

## Discord bot

The API and portal work without an interactive bot token. Team Admins manage the interactive Discord bot from **Administration → Integrations → Discord → Bot**. A new installation starts with the bot off, and the API reapplies the last saved on/off setting after restart. A failed bot connection leaves the HTTP API available.

The bot uses the same required `BASECAMP_ENCRYPTION_KEY` with a separate encryption context. Back up the key separately from the database. Losing it makes the saved token unreadable, and a replacement key cannot decrypt old ciphertext. Team Admins enter the token on the Discord page. The API encrypts it at rest and never returns its value. The portal displays the saved on/off setting separately from the live connection status. `DISCORD_DEVELOPMENT_GUILD_ID` is an optional development-only command registration target; production can omit it.

## Facility attendance display

The API derives a dedicated signing key from `BETTER_AUTH_SECRET` with HKDF-SHA256 for 12-hour display sessions. Rotating the auth secret signs out both users and displays. Changing the display password revokes display sessions alone.

When a Team Admin sets the first display password at `/settings/attendance`, the API generates a random 160-bit Base32 seed and stores it in PostgreSQL encrypted with `BASECAMP_ENCRYPTION_KEY` using AES-256-GCM. Back up that key separately from the database. The API rejects codes until setup is complete. Changing the 8–128 character display password revokes existing display sessions and preserves the seed.

The unlocked display is a TOTP generator. Treat it as a trusted authenticator and restrict physical access and browser extensions. If the seed may have been copied, changing the password alone cannot invalidate it. Take a compromised display offline and suspend code-based attendance until the seed has been replaced and existing display sessions revoked.

Open `/attendance/display` on a trusted facility device and unlock it with the display password. The display holds the seed in page memory and clears it on logout or session expiry. Keep the API and display clocks synchronized. Members enter the displayed code on the dashboard or with `/signin` or `/signout` when the bot is enabled. [Attendance code contract](../../packages/attendance-code/README.md)

The display login uses Nest Throttler in-memory storage with a limit of five attempts per 15 minutes per API-observed IP. Discord submissions share a separate five-attempt-per-minute limit per member across both commands. These limits assume one API instance.

If the dashboard reaches the API through a trusted reverse proxy, set `ATTENDANCE_TRUSTED_PROXY` to that proxy's exact IP address or CIDR (`loopback` for a same-host dashboard). The API supplies the Express-resolved client address to Better Auth and the display login limiter. Server-rendered session checks preserve the forwarding chain, including on retries. The public ingress in front of Next must discard client-supplied `X-Forwarded-For` and set the actual client address. Next's rewrite forwards that header. Do not enable proxy trust if that boundary is not enforced. With the setting absent, the API ignores forwarded addresses and all visitors through one dashboard proxy share authentication and display rate limits.

## Database maintenance

Generate and review migrations from the repository root.

```bash
pnpm --filter api db:generate --name=describe_the_change
pnpm --filter api db:migrate
```

To delete and recreate the local `basecamp` database, then apply all migrations, run `pnpm --filter api db:nuke`. This command only accepts a loopback PostgreSQL URL whose database name is `basecamp`. All data in that database is deleted. Repeat server and OAuth setup before restarting.

Run this from the repository root to add a demo roster to an already migrated local database.

```bash
pnpm db:seed
```

The seed adds 24 fictional users and memberships to the current season, including mentors, student leaders, rookie and veteran students, two removed memberships, and one suspended account. If there is no current season, it creates a May 15–May 14 season using the saved team time zone (default `America/New_York`), provided it does not overlap existing seasons. Open `/roster` while signed in with roster access. The fake users have no login credentials or Discord accounts.

To try Team Admin actions, sign in with your test Discord account first, then run `pnpm db:seed --admin-discord-id '<discord-user-id>'`. The option grants the linked account Team Admin in the current season and logs the change in the roster audit. It requires an existing Discord link and rejects suspended accounts and removed memberships.

The seed reads `apps/api/.env.local`, then `.env`, and only accepts loopback PostgreSQL URLs outside production. It runs in a single transaction, and the plain command preserves existing users and assignments on reruns. Worktrees pointing to the same local database share the demo roster.

Commit the generated SQL, migration journal, and snapshot. Deployment applies pending migrations once, before rolling out API instances. The API does not migrate the database during application startup.

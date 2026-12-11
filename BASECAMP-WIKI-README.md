# Get Basecamp(ing)

Basecamp is where YETI keeps track of our roster, seasons, attendance, team calendar, and outreach. Polar Edge is where we scout at competitions. Basecamp is where we keep track of our own team.

Students can sign in with Discord, see how they're doing on attendance, check in and out with a facility code, see upcoming events, and sign up for outreach. Mentors can fix attendance records with a reason, manage outreach signups, approve hours, and export reports. Team Admins can manage seasons, roster assignments, and team settings. What you can do depends on your role for the season.

The website is in `apps/dashboard` and uses Next.js, React, TypeScript, and Tailwind CSS. It talks to the NestJS API in `apps/api`, which handles sign-in and permissions and uses Drizzle to read and write data in PostgreSQL. pnpm workspaces and Turborepo let both apps share code and run from the same repo.

## Prerequisites

- Git and access to the [Basecamp repo](https://github.com/yeti-robotics/basecamp).
- [Node.js](https://nodejs.org/en/download) 20.19 or newer, plus [pnpm](https://pnpm.io/installation) 12.10.0. Run `node --version` and `pnpm --version` to check.
- [Docker with Docker Compose](https://www.docker.com/get-started/) to run the local database. If you're using Docker Desktop, open it before starting Postgres.
- A Discord account in the server you'll use for testing and access to the [Discord Developer Portal](https://discord.com/developers/applications).
- Python 3 and OpenSSL for the example commands that generate local secrets. On Windows you can run the setup commands in WSL, with Docker available there.

## 1. Clone the repo and install dependencies

```bash
git clone https://github.com/yeti-robotics/basecamp.git
cd basecamp
pnpm install --frozen-lockfile
```

Run the rest of the commands from the repo root. `pnpm install` sets up both apps and the shared packages, including the repo's copy of Turbo.

## 2. Make your local environment files

```bash
cp apps/api/.env.example apps/api/.env.local
cp apps/dashboard/.env.example apps/dashboard/.env.local
```

These files are ignored by Git. Keep your Discord client secret and the secrets you generate in your local file. If you already have local env files, open those and check the settings below before copying anything over them.

In `apps/api/.env.local`, keep the example `DATABASE_URL` if you're using the included Docker database. Keep `BETTER_AUTH_URL=http://localhost:3000` and set `BASECAMP_TIME_ZONE` to your team's time zone. The example uses `America/New_York`. In `apps/dashboard/.env.local`, keep `API_INTERNAL_URL=http://localhost:8000`.

### Set up Discord sign-in

1. Create an application in the Discord Developer Portal and open its **OAuth2** page.
2. Copy the client ID into `DISCORD_CLIENT_ID`. Generate or reset the client secret for this app and copy it into `DISCORD_CLIENT_SECRET`.
3. Under **Redirects**, add `http://localhost:3000/api/auth/callback/discord` and save.
4. Set `DISCORD_GUILD_ID` to the ID of the server you're using. In Discord, turn on **User Settings → Advanced → Developer Mode**, then right-click the server and choose **Copy Server ID**. The example already has YETI's server ID. The account you sign in with has to be a member of that server.

### Generate the local secrets

Run `openssl rand -base64 32` twice. Put the first result in `BETTER_AUTH_SECRET` and the second in `ATTENDANCE_DISPLAY_SESSION_SECRET`. Pick a local password for `ATTENDANCE_DISPLAY_PASSWORD`.

Generate the attendance seed with this command and put the result in `ATTENDANCE_TOTP_SECRET`.

```bash
python3 -c 'import base64,secrets; print(base64.b32encode(secrets.token_bytes(20)).decode().rstrip("="))'
```

The API checks these values at startup. The interactive Discord bot is optional, so you can sign in and use the dashboard with the bot off. If you're working on the bot, see the [API setup guide](https://github.com/yeti-robotics/basecamp/tree/main/apps/api#database-and-authentication).

## 3. Start the database and run Basecamp

```bash
docker compose up -d postgres
pnpm --filter api db:migrate
pnpm dev
```

The migration command sets up the tables in your local database. Run it again when you pull changes that include new migrations. If it fails to connect right after starting Docker, check that Postgres is ready with `docker compose exec postgres pg_isready -U basecamp -d basecamp`, then retry.

Open [the dashboard](http://localhost:3000) and sign in with Discord. The API runs on port 8000. If you hit a port conflict while working in another checkout, see the [worktree guide](https://github.com/yeti-robotics/basecamp/blob/main/docs/development/worktrees.md) for how to run both copies.

### Set up the first season on a fresh database

If you need Team Admin access on a fresh local database, add the Discord user ID of the mentor account you're using to `BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS` in `apps/api/.env.local`. With Developer Mode on, right-click the user's profile in Discord and select **Copy User ID**. Restart the API if it's already running.

Sign in with that account, open **Seasons**, and create a season whose dates include today. The first-season setup makes that account a Team Admin. Once the Team Admin membership is in place, clear the bootstrap setting and restart the API. After that, roles are managed through the roster.

## Recommended VS Code extensions

Install [Tailwind CSS IntelliSense](https://marketplace.visualstudio.com/items?itemName=bradlc.vscode-tailwindcss) for class suggestions and [Biome](https://biomejs.dev/reference/vscode/) for formatting. If you want format on save just for Basecamp, open **Preferences: Open Workspace Settings (JSON)** and add these settings to your existing workspace settings. Keep any personal `.vscode/settings.json` changes local.

```json
{
  "editor.formatOnSave": true,
  "editor.defaultFormatter": "biomejs.biome",
  "tailwindCSS.experimental.configFile": "apps/dashboard/app/globals.css"
}
```

## Before opening a PR

Run `pnpm test`, `pnpm check-types`, and `pnpm lint` from the repo root. If you're adding a new workflow, start with a Chromium test that runs through the dashboard and API together. [Browser workflow guide](https://github.com/yeti-robotics/basecamp/blob/main/docs/development/browser-tests.md)

## Repository and references

- [Basecamp on GitHub](https://github.com/yeti-robotics/basecamp)
- [NestJS docs](https://docs.nestjs.com/)
- [Next.js docs](https://nextjs.org/docs)
- [React 19](https://react.dev/blog/2024/12/05/react-19)
- [TypeScript docs](https://www.typescriptlang.org/docs/)
- [PostgreSQL docs](https://www.postgresql.org/docs/)
- [Drizzle docs](https://orm.drizzle.team/docs/overview)

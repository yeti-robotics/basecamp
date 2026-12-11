# Browser workflow tests

Start new dashboard workflows with a Playwright scenario in `e2e/`. Exercise the action a team member takes and assert the result they can see or download. Use the existing unit and API tests for domain rules, validation and provider error cases.

## Run locally

Use Bash, Node.js 20.19+, pnpm 12.10.0 and a running local Docker engine. From the repository root in a checkout with ports 43170 and 43171 free, run:

```sh
pnpm install --frozen-lockfile
pnpm --dir e2e exec playwright install chromium
pnpm test:e2e
```

On a minimal Linux host, use `pnpm --dir e2e exec playwright install --with-deps chromium` for the browser and its OS libraries. To run a single scenario, use e.g. `pnpm test:e2e -g "downloads"`. Use a separate checkout if the dashboard dev server is already running in yours. Next dev takes a lock on its build directory.

The command creates a PostgreSQL 17 container with an in-memory data directory, a generated database and password, and a random loopback port. It sets the connection URL itself, runs the repository's Drizzle migrations, and loads synthetic fixtures. No Compose setup, app environment files, team credentials or pre-seeded database are needed. Playwright starts the dashboard and API on loopback. The runner removes its container on exit. After a hard kill, `docker ps --filter label=basecamp.browser-tests` lists surviving test containers. Remove the specific abandoned container by ID.

PRs targeting main run the same command in **Browser workflows (Chromium)**. A failed browser test saves a screenshot and trace under `test-results/`. The job retains its failure artifact for three days. Open a trace with `pnpm --dir e2e exec playwright show-trace /absolute/path/to/trace.zip`. Traces can contain the disposable run's cookies. Keep artifacts and browser state out of Git.

## API fixtures

Playwright starts both TypeScript API fixtures from `e2e/fixtures/`. `pnpm test:e2e` runs the built Nest API with synthetic Discord responses and disposable PostgreSQL. `pnpm --filter web test:browser` uses the lightweight profile API fixture and runs without Docker.

## Scenarios

- An established mentor searches by member and status and downloads attendance. The CSV contains all 201 matching records, including the oldest one beyond the table limit, and excludes other members and statuses.
- A mentor corrects a checkout time and supplies a reason. After reloading, the record shows the corrected hours and its history identifies the mentor, reason and change.
- A new synthetic Discord user signs in with the attendance report as their return destination and sees the mentor-only access restriction. A mentor in a separate browser context finds the new member on the roster as an active Rookie Student.

Each browser context signs in through the dashboard. The test replaces Discord's consent, token, profile and guild-membership responses at the provider boundary. Better Auth handles the callback, creates a new database session and sets the browser cookie. The application applies its usual session hooks and authorization checks. The disposable database contains no bot configuration.

## Discord and returning-member follow-ups

Live consent, guild admission, command registration, permissions and delivery require a separate, explicitly scheduled manual smoke run with a development Discord app, a dedicated development guild and test accounts. The PR job stays offline from Discord.

- When the session-creation hook preserves a returning Mentor’s season role, seed a Mentor only in the preceding season, sign in through a **new session**, and verify the current Mentor assignment and attendance access. Main currently assigns Student in that hook. The Discord attendance changes in [#56](https://github.com/yeti-robotics/basecamp/pull/56) exercise a different entry point.
- After [#57](https://github.com/yeti-robotics/basecamp/pull/57), exercise mentor-assisted Discord sign-in and sign-out with synthetic interactions and verify the target's attendance history shows the mentor's actions. Main's dashboard correction path already records history. The Discord command audit entries depend on that change.

A cold Chromium run reached the profile form, filled a preferred name and clicked Save, but the request contained an empty name and returned HTTP 400. The enrollment scenario reads the mentor’s roster before the newcomer visits their profile. For a separate profile regression, exercise input during the initial page load and verify the submitted name persists after a dashboard reload.

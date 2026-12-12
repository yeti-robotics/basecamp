# Browser tests

Use the integrated Chromium suite for new dashboard workflows. Test the action a team member takes and the result they can see or download. Use unit and API tests for domain rules, validation, and provider errors.

## Integrated dashboard and API

From the repository root, with Bash, a running Docker engine, and ports 43170 and 43171 free, run:

```sh
pnpm install --frozen-lockfile
pnpm --dir e2e exec playwright install chromium
pnpm test:e2e
```

On a minimal Linux host, add `--with-deps` to the Chromium install command. Run one scenario with `pnpm test:e2e -g "downloads"`. Use a separate checkout if Next dev already holds the build directory lock in yours. [Workflow scenarios](../e2e/workflows.spec.ts)

The runner starts PostgreSQL 17 in a disposable Docker container on a random loopback port, applies Drizzle migrations, and loads synthetic fixtures. It starts the real API and dashboard on loopback. It supplies test settings without using app environment files or team credentials. The suite replaces Discord's OAuth and guild-membership responses while exercising Better Auth's callback, database sessions, and application authorization. Bot settings tests use a simulated Discord connection.

The runner removes its container on exit. After a hard kill, use `docker ps --filter label=basecamp.browser-tests` to find the abandoned container and remove that specific container by ID.

The **Browser workflows (Chromium)** PR job runs the same suite. Failure screenshots and traces are available under `test-results/` and retained in the CI artifact for three days. A trace can include disposable session cookies. Keep traces and browser state out of Git.

```sh
pnpm --dir e2e exec playwright show-trace /absolute/path/to/trace.zip
```

## Dashboard against a fixture API

Both browser suites compile their TypeScript API launchers before starting them. Find the launchers in [e2e/fixtures](../e2e/fixtures).

Run these checks for regressions in [streaming and live queries](dashboard-data.md), profile editing, and signed-out navigation. They use ports 43172 and 43173 and need no Docker database. The **Test** CI job also runs them. [Dashboard browser tests](../apps/dashboard/browser)

```sh
pnpm --filter web exec playwright install chromium
pnpm --filter web test:browser
```

Both suites accept `BROWSER_EXECUTABLE` to use an installed Chromium binary. Leave it unset to use the Playwright browser.

## Live Discord

For changes to OAuth consent, guild admission, command registration, or command delivery, arrange a manual smoke test with a development Discord app, a dedicated test server, and test accounts. CI uses offline fixtures for these boundaries.

# Basecamp contributor rules

- Codex-managed worktrees copy the ignored app environment files listed in `.worktreeinclude` when created. Keep these independent copies out of Git.
- In Codex Local Environments, set the worktree setup command to `./scripts/setup-worktree.sh`. The script runs `pnpm install --frozen-lockfile`. Keep migrations and database resets out of worktree setup.
- Run `pnpm dev` for the default API (8000) and dashboard (3000), or use the filtered commands and port settings in [the worktree guide](docs/worktrees.md) when another worktree is running.
- Run `pnpm test` and `pnpm check-types` from the repository root. Do not stop another worktree's servers or run destructive database commands against a shared database.

For a new user workflow, start with a Chromium scenario that exercises the dashboard and API together. Keep focused tests for domain rules and edge cases. See the [browser workflow guide](docs/browser-tests.md).

## Dates and time zones

Follow the [date and time zone convention](docs/time-zones.md). Store instants as `timestamptz`, keep calendar dates as `date`, and use the team zone unless an event overrides it.

## Commits and pull requests

- Use Conventional Commits for commit subjects and PR titles. Write `type: summary` or `type(scope): summary`, for example `fix(auth): prevent dashboard flash`.
- To check a title locally, run `printf '%s\n' 'fix(auth): prevent dashboard flash' | pnpm exec commitlint`. To check branch commits, run `pnpm exec commitlint --from origin/main --to HEAD --git-log-args=--no-merges`.

## Dashboard data fetching

Before changing dashboard requests, read [the data fetching standards](docs/dashboard-data.md).
Keep member API calls behind domain loaders in `apps/dashboard/lib`. Add regression
coverage for new query lifetimes and stream boundaries. Run `pnpm --filter web test:browser`
for these changes as well as the root checks.

# Worktree development

- Codex-managed worktrees copy the ignored app environment files listed in `.worktreeinclude` when created. They are independent copies; do not commit them.
- In Codex Local Environments, set the worktree setup command to `./scripts/setup-worktree.sh`. This runs `pnpm install --frozen-lockfile`; never run migrations or database resets as part of setup.
- Run `pnpm dev` for the default API (8000) and dashboard (3000), or use the filtered commands and port settings in [the worktree guide](docs/development/worktrees.md) when another worktree is running.
- Run `pnpm test` and `pnpm check-types` from the repository root. Do not stop another worktree's servers or run destructive database commands against a shared database.

For a new user workflow, start with a Chromium scenario that exercises the dashboard and API together. Keep focused tests for domain rules and edge cases. See the [browser workflow guide](docs/development/browser-tests.md).

## Commits and pull requests

- Use Conventional Commits for commit subjects and PR titles. Write `type: summary` or `type(scope): summary`, for example `fix(auth): prevent dashboard flash`.
- To check a title locally, run `printf '%s\n' 'fix(auth): prevent dashboard flash' | pnpm exec commitlint`. To check branch commits, run `pnpm exec commitlint --from origin/main --to HEAD --git-log-args=--no-merges`.

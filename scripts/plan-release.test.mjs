import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('manual releases stay on 0.x and cover only unreleased commits', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'basecamp-release-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Release test');
  git('config', 'user.email', 'test@example.org');
  const output = join(cwd, 'output');
  function plan(message) {
    git('commit', '--allow-empty', '-m', message);
    writeFileSync(output, '');
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('./plan-release.mjs', import.meta.url))],
      {
        cwd,
        env: {
          ...process.env,
          GITHUB_SERVER_URL: 'https://github.com',
          GITHUB_REPOSITORY: 'example/project',
          GITHUB_OUTPUT: output,
          RUNNER_TEMP: cwd,
        },
      },
    );
    return readFileSync(output, 'utf8').trim();
  }

  assert.equal(plan('feat: add dashboard'), 'tag=v0.1.0');
  git('tag', 'v0.1.0');
  assert.equal(plan('docs: explain usage'), '');
  assert.equal(plan('fix: restore login'), 'tag=v0.1.1');
  const notes = readFileSync(join(cwd, 'release-notes.md'), 'utf8');
  assert.match(notes, /restore login/);
  assert.doesNotMatch(notes, /add dashboard/);
  git('tag', 'v0.1.1');
  assert.equal(plan('feat: export data'), 'tag=v0.2.0');
  git('tag', 'v0.2.0');
  assert.equal(plan('fix(api)!: remove legacy endpoint'), 'tag=v0.3.0');
  assert.match(readFileSync(join(cwd, 'release-notes.md'), 'utf8'), /BREAKING CHANGES/);
});

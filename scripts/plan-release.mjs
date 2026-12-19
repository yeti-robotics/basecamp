import { execFileSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeCommits } from '@semantic-release/commit-analyzer';
import { generateNotes } from '@semantic-release/release-notes-generator';
import semver from 'semver';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

const previous = git('tag', '--merged', 'HEAD', '--sort=-version:refname')
  .split('\n')
  .find((tag) => /^v\d+\.\d+\.\d+$/.test(tag) && semver.valid(tag));

const range = previous ? `${previous}..HEAD` : 'HEAD';
const commits = git('log', '-z', '--format=%H%n%B', range)
  .split('\0')
  .filter(Boolean)
  .map((entry) => {
    const [hash, ...lines] = entry.split('\n');
    return { hash, message: lines.join('\n') };
  });

const preset = 'conventionalcommits';
const context = { commits, cwd: process.cwd(), logger: { log() {} } };
const bump = await analyzeCommits({ preset }, context);
if (!bump) {
  console.log('No release-worthy commits since the last release.');
} else {
  // During 0.x development, breaking changes advance the minor version.
  const version = previous ? semver.inc(previous, bump === 'major' ? 'minor' : bump) : '0.1.0';
  if (!version?.startsWith('0.')) throw new Error('Expected a 0.x release');

  const gitTag = `v${version}`;
  const notes = await generateNotes(
    { preset },
    {
      ...context,
      options: {
        repositoryUrl: `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}`,
      },
      lastRelease: { gitTag: previous },
      nextRelease: { version, gitTag },
    },
  );
  console.log(`Releasing ${gitTag}`);
  writeFileSync(join(process.env.RUNNER_TEMP, 'release-notes.md'), notes);
  appendFileSync(process.env.GITHUB_OUTPUT, `tag=${gitTag}\n`);
}

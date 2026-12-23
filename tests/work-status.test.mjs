// The banner's two status lines, read from scratch repositories.
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import fs, { mkdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { sh, tempDir } from './eval-fixture.mjs';
import { workStatus } from '../plugins/mochi/scripts/work-status.mjs';

const PLAN = '# Returns\n\n## Slices\n\n1. a (~10 lines)\n2. b (~10 lines)\n3. c (~10 lines)\n';
const COMMIT = 'git -c user.name=shop -c user.email=shop@example.invalid commit -q --allow-empty -m base';
const write = (dir, path, text) => {
  mkdirSync(join(dir, path, '..'), { recursive: true });
  writeFileSync(join(dir, path), text);
};
// A repository on a branch, with the plan 20261105-store-returns and the
// slice of each builder step: null is a step of a fix round.
const repo = ({ branch = 'feat/store-returns', plan = PLAN, slices = [] } = {}) => {
  const dir = tempDir('work-status-');
  sh(dir, `git init -q -b '${branch}' && ${COMMIT}`);
  write(dir, '.mochi/plans/20261105-store-returns.md', plan);
  slices.forEach((n, index) => write(dir, `.mochi/runs/20261105-store-returns/${String(index + 1).padStart(2, '0')}-builder/request.json`, JSON.stringify({ params: n ? { slice: { n } } : {} })));
  return dir;
};
const BRANCH = 'Branch feat/store-returns';

test('the newest builder step gives the slice, by number, and a fix round after it does not count', () => {
  assert.deepEqual(workStatus(repo({ slices: [1, 2] })), [BRANCH, 'Plan   store-returns, slice 2 of 3']);
  assert.deepEqual(workStatus(repo({ slices: [...Array(99).fill(1), 3, null] })), [BRANCH, 'Plan   store-returns, slice 3 of 3']);
});

test('with no step, a slice above the count or a plan that cannot be parsed, the slug shows alone', () => {
  for (const options of [{}, { slices: [4] }, { slices: [1], plan: 'no slices here' }]) assert.deepEqual(workStatus(repo(options)), [BRANCH, 'Plan   store-returns'], JSON.stringify(options));
});

test('a plan shows on its own branch only, and the newest of two with one slug', () => {
  assert.deepEqual(workStatus(repo({ branch: 'store-returns' })), ['Branch store-returns', 'Plan   store-returns']);
  assert.deepEqual(workStatus(repo({ branch: 'fix/online-store-returns' })), ['Branch fix/online-store-returns']);
  const dir = repo({ slices: [2] });
  write(dir, '.mochi/plans/20261201-store-returns.md', PLAN);
  assert.deepEqual(workStatus(dir), [BRANCH, 'Plan   store-returns']);
});

test('a .mochi/ that git tracks gives no plan line, and the branch still shows', () => {
  const dir = repo({ slices: [1] });
  sh(dir, `git add -A && ${COMMIT}`);
  assert.deepEqual(workStatus(dir), [BRANCH]);
});

test('a .mochi/ or a plans folder that is a link is not even listed', (t) => {
  const listed = t.mock.method(fs, 'readdirSync');
  syncBuiltinESMExports();
  t.after(() => {
    listed.mock.restore();
    syncBuiltinESMExports();
  });
  assert.deepEqual(workStatus(repo()), [BRANCH, 'Plan   store-returns']);
  assert.ok(listed.mock.callCount() > 0);
  for (const path of ['.mochi', '.mochi/plans']) {
    const dir = repo();
    const elsewhere = join(tempDir('work-status-'), 'elsewhere');
    renameSync(join(dir, path), elsewhere);
    symlinkSync(elsewhere, join(dir, path));
    listed.mock.resetCalls();
    assert.deepEqual(workStatus(dir), [BRANCH], path);
    assert.equal(listed.mock.callCount(), 0, path);
  }
});

test('a detached HEAD, a repository with no commit and a folder with no git give no line, and a commit gives the branch', () => {
  const dir = repo();
  assert.equal(workStatus(dir)[0], BRANCH);
  sh(dir, 'git checkout -q --detach');
  assert.deepEqual(workStatus(dir), []);
  assert.deepEqual(workStatus(tempDir('work-status-')), []);
  const empty = tempDir('work-status-');
  sh(empty, 'git init -q -b main');
  assert.deepEqual(workStatus(empty), []);
  sh(empty, COMMIT);
  assert.deepEqual(workStatus(empty), ['Branch main']);
});

test('git runs with the lazy fetch of a partial clone off', (t) => {
  const bin = tempDir('work-status-');
  writeFileSync(join(bin, 'git'), '#!/bin/sh\nprintf "$PWD\\nrefs/heads/lazy-fetch-${GIT_NO_LAZY_FETCH:-on}\\n"\n', { mode: 0o755 });
  // The same call, to the fake git, with time for it to start on a busy machine.
  const { execFileSync } = childProcess;
  const git = t.mock.method(childProcess, 'execFileSync', (file, args, options) => execFileSync(file, args, { ...options, timeout: 30_000, env: { ...options.env, PATH: bin } }));
  syncBuiltinESMExports();
  t.after(() => {
    git.mock.restore();
    syncBuiltinESMExports();
  });
  assert.deepEqual(workStatus(bin), ['Branch lazy-fetch-1']);
});

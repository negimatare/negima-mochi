import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV } from './eval-fixture.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PLUGIN = fileURLToPath(new URL('../plugins/mochi', import.meta.url));
const FILES = ['principles/core.md', 'principles/code.md', 'principles/writing.md', 'workflow.md'];

const principlesHook = () => {
  const hooks = JSON.parse(readFileSync(`${PLUGIN}/hooks/hooks.json`, 'utf8'));
  return hooks.hooks.SessionStart.flatMap((entry) => entry.hooks.map((hook) => hook.command)).find((command) => command.includes('principles/'));
};

test('the session start prints the principles of each reader, then the workflow', () => {
  const run = spawnSync('sh', ['-c', principlesHook()], { encoding: 'utf8', env: { ...ENV, CLAUDE_PLUGIN_ROOT: PLUGIN } });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, FILES.map((file) => readFileSync(`${PLUGIN}/${file}`, 'utf8')).join(''));
});

test('the printed text fits in the hook context, which Claude Code cuts at 10,000 characters', () => {
  const length = FILES.reduce((total, file) => total + readFileSync(`${PLUGIN}/${file}`, 'utf8').length, 0);
  assert.ok(length < 9800, `${length} characters`);
});

test('no file of the kit names the old principles.md', () => {
  const grep = spawnSync('git', ['grep', '--untracked', '-l', '-e', 'principles\\.md', '--', ':!CHANGELOG.md', ':!tests/principles.test.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(grep.status, 1, `these files name it:\n${grep.stdout}${grep.stderr}`);
});

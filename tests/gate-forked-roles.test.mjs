// The forked-role gate: a PreToolUse hook on Skill that lets a forked role
// skill run only on an open request of its coordinator.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { coordinatorsOf, decide, reasonFor, WINDOW_MS } from '../plugins/mochi/scripts/gate-forked-roles.mjs';
import { ENV, sh, tempDir } from './eval-fixture.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/scripts/gate-forked-roles.mjs', import.meta.url));
const NOW = Date.parse('2026-12-18T10:00:00Z');
const repo = () => {
  const dir = tempDir('gate-');
  sh(dir, 'git init -q -b main');
  return dir;
};
// A step folder as role-step.mjs writes it, created `ago` ms before NOW.
const step = (dir, role, { ago = 60_000, result = false, run = '20261218-shop', n = '01', requestRole = role } = {}) => {
  const folder = join(dir, '.mochi/runs', run, `${n}-${role}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'request.json'), JSON.stringify({ contract: 1, role: requestRole, step: `${n}-${role}` }));
  writeFileSync(join(folder, 'spawn.json'), JSON.stringify({ created: new Date(NOW - ago).toISOString(), model: null }));
  if (result) writeFileSync(join(folder, 'result.json'), '{}');
  return folder;
};
const call = (dir, skill) => decide({ tool_name: 'Skill', tool_input: { skill }, cwd: dir }, { now: NOW });

test('a forked role with no open request is blocked, and the reason names its coordinator', () => {
  const dir = repo();
  assert.equal(call(dir, 'mochi:committer'), reasonFor('committer', 'commit'));
  assert.match(call(dir, 'mochi:committer'), /Run the `commit` skill instead/, 'a direct call, in the words that the session reads');
  assert.match(call(dir, 'mochi:tidier'), /Run the `tidy` skill instead/);
  assert.match(call(dir, 'mochi:pr-writer'), /Run the `pr` skill instead/);
  assert.match(call(dir, 'committer'), /Run the `commit` skill instead/, 'a bare name is gated too');
  assert.match(call(dir, 'mochi:stacker'), /Run the `build`, `pr` or `review` skill instead/, 'a role with three coordinators names them all');
});

test("the coordinator's open request lets the call through", () => {
  const dir = repo();
  step(dir, 'committer');
  assert.equal(call(dir, 'mochi:committer'), null);
  assert.match(call(dir, 'mochi:tidier'), /`tidy`/, 'only the role whose request is open');
});

test('a closed, stale, future or mislabelled request does not open the gate', () => {
  const closed = repo();
  step(closed, 'committer', { result: true });
  assert.match(call(closed, 'mochi:committer'), /`commit`/);
  const stale = repo();
  step(stale, 'committer', { ago: WINDOW_MS + 1000 });
  assert.match(call(stale, 'mochi:committer'), /`commit`/);
  const future = repo();
  step(future, 'committer', { ago: -60_000 });
  assert.match(call(future, 'mochi:committer'), /`commit`/);
  const other = repo();
  step(other, 'committer', { requestRole: 'tidier' });
  assert.match(call(other, 'mochi:committer'), /`commit`/);
  const recent = repo();
  step(recent, 'committer', { ago: WINDOW_MS - 1000, run: 'r2', n: '03' });
  assert.equal(call(recent, 'mochi:committer'), null, 'the twin: a recent open request in any run passes');
});

test('other skills and other tools pass without a look at .mochi/runs/', () => {
  const notRepo = tempDir('gate-none-');
  const noGit = { now: NOW, repoOf: () => assert.fail('the gate read the repository') };
  for (const skill of ['mochi:commit', 'mochi:review', 'mochi:tidy', 'acme:committer', 'review'])
    assert.equal(decide({ tool_name: 'Skill', tool_input: { skill }, cwd: notRepo }, noGit), null, skill);
  assert.equal(decide({ tool_name: 'Bash', tool_input: { command: 'git commit' }, cwd: notRepo }, noGit), null);
});

test('the hook exits 2 with the reason when it blocks, 0 when it passes, and fails open with a stderr line', () => {
  const dir = repo();
  const hook = (input) => spawnSync(process.execPath, [SCRIPT], { input, encoding: 'utf8', env: ENV });
  const blocked = hook(JSON.stringify({ tool_name: 'Skill', tool_input: { skill: 'mochi:committer' }, cwd: dir }));
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /Run the `commit` skill instead/);
  const passed = hook(JSON.stringify({ tool_name: 'Skill', tool_input: { skill: 'mochi:review' }, cwd: dir }));
  assert.deepEqual([passed.status, passed.stderr], [0, '']);
  for (const input of ['not json', JSON.stringify({ tool_name: 'Skill', tool_input: { skill: 'mochi:committer' }, cwd: tempDir('gate-nogit-') })]) {
    const open = hook(input);
    assert.equal(open.status, 0, input);
    assert.match(open.stderr, /forked-role gate could not check this call .*; it goes through/);
  }
});

test('each forked role has its coordinators, and hooks.json runs the gate on Skill only', () => {
  assert.deepEqual(['committer', 'pr-writer', 'tidier', 'stacker'].map((role) => coordinatorsOf(role)), [['commit'], ['pr'], ['tidy'], ['build', 'pr', 'review']]);
  const hooks = JSON.parse(readFileSync(fileURLToPath(new URL('../plugins/mochi/hooks/hooks.json', import.meta.url)), 'utf8'));
  const entry = hooks.hooks.PreToolUse.find(({ hooks: list }) => list.some(({ command }) => command.endsWith('/scripts/gate-forked-roles.mjs')));
  assert.ok(entry, 'a PreToolUse entry runs the gate');
  assert.equal(entry.matcher, 'Skill');
});

test("the stacker goes through on any of its coordinators' open requests", () => {
  const dir = repo();
  assert.match(call(dir, 'mochi:stacker'), /no request of the stacker is open/);
  step(dir, 'stacker');
  assert.equal(call(dir, 'mochi:stacker'), null);
});

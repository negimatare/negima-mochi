// Who makes a tool call (role-caller.mjs): the kit's agents and forked roles
// with their access, the step folder each is bound to, and everyone else.
import assert from 'node:assert/strict';
import { mkdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { callerOf } from '../plugins/mochi/scripts/role-caller.mjs';
import { sh, tempDir } from './eval-fixture.mjs';
import { PLUGINS, agent, forkMessage, repo, step } from './role-fixture.mjs';

const DIR = repo();
const FINDER = step(DIR, 'finder');
const FINDER_2 = step(DIR, 'finder');
const PR_WRITER = step(DIR, 'pr-writer');
const COMMITTER = step(DIR, 'committer');

const who = (type, first, extra) => callerOf(agent(DIR, type, first, extra));

test('the main session has no agent_id', () => {
  assert.deepEqual(callerOf({ cwd: DIR, tool_name: 'Bash' }), { kind: 'main' });
});

test('a read-only role is bound to the one step folder its prompt names', () => {
  const finder = who('mochi:finder', FINDER);
  assert.equal(finder.access, 'read-only');
  assert.equal(finder.role, 'finder');
  assert.equal(finder.folder, FINDER);
  assert.equal(who('mochi:finder', [{ type: 'text', text: FINDER }]).folder, FINDER, 'content as a list of blocks');
  assert.equal(who('mochi:finder', `${FINDER} and ${FINDER_2}`).folder, null, 'two folders bind none');
  assert.equal(who('mochi:finder', 'review the cart').folder, null, 'no folder');
});

test('a domain reviewer binds to the finder folder it runs as', () => {
  const reviewer = who('mochi:049-abject-testament', `Run as the finder role for the step folder \`${FINDER}\`: read its \`request.json\`.`);
  assert.equal(reviewer.access, 'read-only');
  assert.equal(reviewer.role, null);
  assert.equal(reviewer.folder, FINDER);
});

test('an agent that is not a role is read-only, with no folder', () => {
  const barRaiser = who('mochi:05-032-mendicant-bias', 'Challenge .plans/x.md');
  assert.deepEqual([barRaiser.access, barRaiser.folder], ['read-only', null]);
});

test('a write role keeps its access, and no folder is looked for', () => {
  const builder = who('mochi:builder', step(DIR, 'builder'));
  assert.deepEqual([builder.access, builder.role, builder.folder], ['write', 'builder', null]);
});

test('a fork is a role only when its skill folder is one of this plugin', () => {
  const writer = who('general-purpose', forkMessage('pr-writer', PR_WRITER));
  assert.deepEqual([writer.kind, writer.role, writer.access, writer.folder], ['agent', 'pr-writer', 'read-only', PR_WRITER]);
  const committer = who('general-purpose', forkMessage('committer', COMMITTER));
  assert.deepEqual([committer.role, committer.access, committer.folder], ['committer', 'git', null]);
  const other = tempDir('roles-other-plugin-');
  mkdirSync(join(other, 'skills/pr-writer'), { recursive: true });
  assert.equal(who('general-purpose', forkMessage('pr-writer', PR_WRITER, other)).kind, 'other', "another plugin's pr-writer");
  assert.equal(who('general-purpose', `Look into ${PR_WRITER}`).kind, 'other', 'a plain general-purpose agent');
  assert.equal(who('general-purpose', null).kind, 'other', 'a fork whose transcript cannot be read');
  assert.equal(who('general-purpose', `x\n${forkMessage('pr-writer', PR_WRITER)}`).kind, 'other', 'the skill line must be the first line');
});

test('an agent of a plugin the kit does not know is left alone', () => {
  assert.equal(who('shop:helper', FINDER).kind, 'other');
  assert.equal(who('Explore', FINDER).kind, 'other');
  assert.equal(who('mochi-react:000-tragic-solitude', FINDER).kind, 'other', 'a stack plugin with no registry entry');
});

test('a stack plugin in the registry has read-only agents', () => {
  const dir = repo();
  const root = join(PLUGINS, 'mochi-react');
  mkdirSync(join(dir, '.mochi/registry'), { recursive: true });
  writeFileSync(join(dir, '.mochi/registry/mochi-react.json'), JSON.stringify({ plugin: 'mochi-react', root, stack: join(root, 'scripts/stack.mjs'), conventions: [] }));
  const reviewer = callerOf(agent(dir, 'mochi-react:000-tragic-solitude', 'review src'));
  assert.deepEqual([reviewer.kind, reviewer.access], ['agent', 'read-only']);
});

test('with a .mochi/ that is not the kit own, every plugin agent is read-only and nothing binds', () => {
  const dir = repo();
  const folder = step(dir, 'finder');
  sh(dir, 'git add -f .mochi/runs && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m planted');
  assert.equal(callerOf(agent(dir, 'mochi-react:000-tragic-solitude', 'x')).access, 'read-only');
  assert.equal(callerOf(agent(dir, 'shop:helper', 'x')).access, 'read-only');
  const finder = callerOf(agent(dir, 'mochi:finder', folder));
  assert.deepEqual([finder.access, finder.folder], ['read-only', null]);
});

test('with no readable transcript, a read-only subagent falls back', () => {
  assert.deepEqual([who('mochi:finder', null).fallback, who('mochi:finder', null).folder], [true, null]);
  assert.equal(who('mochi:finder', FINDER, { agent_id: '../x' }).fallback, true, 'an agent_id that is not plain is not read');
  assert.equal(who('mochi:finder', 'x'.repeat(300 * 1024)).fallback, true, 'a first line over the cap is not read');
  assert.equal(who('mochi:finder', FINDER).fallback, false);
});

test('a folder binds only when it is the kit own, at its real path, for this repository', () => {
  const dir = repo();
  const folder = step(dir, 'finder', 'r2');
  assert.equal(callerOf(agent(dir, 'mochi:finder', folder)).folder, folder, 'the twin: a plain folder binds');
  const elsewhere = repo();
  const foreign = step(elsewhere, 'finder', 'r3');
  assert.equal(callerOf(agent(dir, 'mochi:finder', foreign)).folder, null, "another repository's folder");
  const moved = join(tempDir('roles-run-'), 'r4');
  renameSync(join(dir, '.mochi/runs/r2'), moved);
  symlinkSync(moved, join(dir, '.mochi/runs/r2'));
  assert.equal(callerOf(agent(dir, 'mochi:finder', folder)).folder, null, 'a run folder that is a link');
  const committerStep = step(dir, 'committer', 'r5');
  assert.equal(callerOf(agent(dir, 'mochi:finder', committerStep)).folder, null, 'a folder of a role that is not read-only');
});

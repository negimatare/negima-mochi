// The read-only hook (guard-roles.mjs), run as Claude Code runs it: each
// blocked call has a twin that goes through, so a hook that blocks
// everything fails too.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, tempDir } from './eval-fixture.mjs';
import { agent, forkMessage, repo, step } from './role-fixture.mjs';

const HOOK = fileURLToPath(new URL('../plugins/mochi/scripts/guard-roles.mjs', import.meta.url));

const run = (input) => {
  const result = spawnSync(process.execPath, [HOOK], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env: ENV });
  return { status: result.status, reason: result.stderr };
};
const passes = (input, why) => assert.deepEqual(run(input), { status: 0, reason: '' }, why);
const blocks = (input, pattern, why) => {
  const { status, reason } = run(input);
  assert.equal(status, 2, why ?? JSON.stringify(input.tool_input));
  if (pattern) assert.match(reason, pattern, why);
  return reason;
};
const write = (input, file_path, tool = 'Write') => ({ ...input, tool_name: tool, tool_input: tool === 'NotebookEdit' ? { notebook_path: file_path, new_source: 'x' } : { file_path, content: 'x' } });
const bash = (input, command) => ({ ...input, tool_name: 'Bash', tool_input: { command } });

const DIR = repo();
const FINDER = step(DIR, 'finder');
const OTHER_FINDER = step(DIR, 'finder');
const finder = agent(DIR, 'mochi:finder', FINDER);

test('a read-only role writes inside its own step folder, with every file tool', () => {
  for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
    passes(write(finder, join(FINDER, 'result.json'), tool), `${tool} in the folder`);
    blocks(write(finder, join(DIR, 'src/cart.ts'), tool), /outside your step folder.*Write only inside your step folder/, `${tool} in src/`);
  }
  passes(write({ ...finder, cwd: FINDER }, 'notes.md'), 'a path relative to the folder');
});

test('a write that leaves the folder by a path trick is blocked', () => {
  passes(write(finder, join(FINDER, 'sub/out.json')), 'the twin: a new file in a new subfolder');
  blocks(write(finder, `${FINDER}/sub/../../${OTHER_FINDER.split('/').pop()}/result.json`), /not a plain path/, 'a .. segment');
  blocks(write(finder, join(OTHER_FINDER, 'result.json')), /outside your step folder/, "a sibling finder's folder");
  const away = tempDir('roles-away-');
  symlinkSync(away, join(FINDER, 'link'));
  blocks(write(finder, join(FINDER, 'link/x.json')), /outside your step folder/, 'a link out of the folder');
  blocks(write(finder, join(FINDER, '-delete')), /starts with -/, 'a name that starts with -');
  blocks(write(finder, FINDER), /outside/, 'the folder itself');
});

test("a read-only role never writes its request.json, also by a case variant", () => {
  blocks(write(finder, join(FINDER, 'request.json')), /request\.json is your coordinator/);
  // On a disk that folds case (macOS), Request.json is the same file as
  // request.json, and a check by name would let a role rewrite its request
  // (for example to say may-run-tests: true). The hook compares device and
  // inode, so the variant is blocked there; on Linux it is another file.
  const folds = existsSync(join(FINDER, 'REQUEST.JSON'));
  if (folds) blocks(write(finder, join(FINDER, 'Request.json')), /request\.json is your coordinator/, 'the same file on this disk');
  else passes(write(finder, join(FINDER, 'Request.json')), 'another file on a disk that keeps case');
  const linked = join(FINDER, 'alias.json');
  symlinkSync(join(FINDER, 'request.json'), linked);
  blocks(write(finder, linked), /request\.json/, 'a link to it');
});

test('an agent with no step folder writes no file', () => {
  const barRaiser = agent(DIR, 'mochi:05-032-mendicant-bias', 'Challenge .plans/x.md');
  blocks(write(barRaiser, join(DIR, '.plans/x.md')), /no step folder.*Put what you found in your reply/);
  blocks(write(barRaiser, join(FINDER, 'result.json')), /no step folder/, "even into a finder's folder");
});

test('the forked pr-writer writes only in its folder', () => {
  const folder = step(DIR, 'pr-writer');
  const writer = agent(DIR, 'general-purpose', forkMessage('pr-writer', folder));
  passes(write(writer, join(folder, 'body.md')));
  blocks(write(writer, join(DIR, 'README.md')), /the pr-writer role is read-only/);
});

test('with no transcript, a read-only role writes in one open folder of one run', () => {
  const dir = repo();
  const first = step(dir, 'finder', 'r1');
  const later = step(dir, 'verifier', 'r2');
  const done = step(dir, 'finder', 'r1');
  writeFileSync(join(done, 'result.json'), '{}');
  const lost = agent(dir, 'mochi:finder', null);
  blocks(write(lost, join(dir, 'src/cart.ts')), /outside/, 'the project');
  blocks(write(lost, join(done, 'notes.md')), /outside/, 'a folder that already has its result');
  passes(write(lost, join(first, 'result.json')), 'an open folder');
  assert.equal(readFileSync(join(dir, '.mochi/agents', lost.agent_id), 'utf8'), 'r1\n', 'the write binds it to run r1');
  blocks(write(lost, join(later, 'result.json')), /another run/, 'an open folder of another run');
  blocks(write(lost, join(first, 'request.json')), /request\.json/, 'its request.json');
});

test('the main session, the write roles and other agents are not held', () => {
  const src = join(DIR, 'src/cart.ts');
  passes(write({ cwd: DIR, session_id: 's' }, src), 'the main session');
  passes(write(agent(DIR, 'mochi:builder', step(DIR, 'builder')), src), 'the builder');
  passes(write(agent(DIR, 'general-purpose', forkMessage('committer', step(DIR, 'committer'))), src), 'the forked committer');
  passes(write(agent(DIR, 'shop:helper', 'x'), src), 'an agent of another plugin');
  passes('not json', 'input that is not a hook');
});

test('no agent answers a finding as the user', () => {
  const builder = agent(DIR, 'mochi:builder', step(DIR, 'builder'));
  const answer = 'node /kit/skills/review/scripts/findings-file.mjs answer R1-1 --id x --verdict wrong --reason "it holds"';
  passes(bash(builder, answer), 'the twin: no --by, which is the builder');
  passes(bash(builder, `${answer} --by builder`));
  passes(bash(builder, `${answer} --by "builder"`), 'a quoted builder');
  for (const command of [
    `${answer} --by user`,
    `${answer} --by=user`,
    `${answer} --by $WHO`,
    "node /kit/skills/review/scripts/findings-fil\\e.mjs answer R1-1 --verdict wrong --reason x --b''y us''er",
    `sh -c '${answer.replaceAll('"', '')} --by user'`,
    `sh -c "node /kit/findings-file.mjs answer R1 --verdict wrong --reason x --b''y user"`,
  ])
    blocks(bash(builder, command), /Only the main session records the user's answer/, command);
  blocks(bash(agent(DIR, 'general-purpose', forkMessage('committer', step(DIR, 'committer'))), `${answer} --by user`), /Only the main session/, 'a fork');
  blocks(bash(agent(DIR, 'shop:helper', 'x'), `${answer} --by user`), /Only the main session/, 'an agent of another plugin');
  passes(bash({ cwd: DIR, session_id: 's' }, `${answer} --by user`), 'the main session records the answer');
});

test('a hostile .mochi/ binds nothing, so a read-only role writes nothing', () => {
  const dir = repo();
  const folder = step(dir, 'finder');
  mkdirSync(join(dir, '.mochi/agents'), { recursive: true });
  passes(write(agent(dir, 'mochi:finder', folder), join(folder, 'result.json')), 'the twin: the kit own .mochi/');
  writeFileSync(join(dir, '.mochi/.gitignore'), '');
  spawnSync('git', ['add', '.mochi'], { cwd: dir, env: ENV });
  blocks(write(agent(dir, 'mochi:finder', folder), join(folder, 'result.json')), /no step folder/);
});

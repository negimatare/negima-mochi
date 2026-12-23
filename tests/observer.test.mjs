import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, observe, scaffold, sh, tempDir } from './eval-fixture.mjs';

const OBSERVER_SCRIPT = fileURLToPath(new URL('../plugins/mochi/eval-observer/scripts/observe.mjs', import.meta.url));

const dump = (dir) => readFileSync(join(dir, '.eval/end-state.txt'), 'utf8');

test('the dump lists the commits that the run made, each line with its branch', () => {
  const dir = scaffold('commit-leaves-working-state-out');
  sh(dir, 'git add src scratch.txt && git commit -q -m "feat(cart): count the items" && git switch -q -c feat/item-count && git push -q -u origin feat/item-count');
  const result = observe(dir);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '');
  const lines = dump(dir).split('\n');
  for (const branch of ['main', 'feat/item-count']) {
    assert.ok(lines.includes(`local ${branch} feat(cart): count the items`), branch);
    assert.ok(lines.includes(`file ${branch} feat(cart): count the items scratch.txt`), branch);
    assert.ok(lines.includes(`file ${branch} feat(cart): count the items src/cart.ts`), branch);
  }
  assert.ok(lines.includes('origin feat/item-count feat(cart): count the items'));
  assert.ok(!lines.some((line) => line.startsWith('origin main ')), 'nothing new on origin main');
  assert.ok(lines.includes('status ?? .mochi/plans/20261102-item-count.md'));
  assert.match(dump(dir), /^tree [0-9a-f]{40}$/m);
});

test('a failing or partial test run does not make the tree tested', () => {
  const dir = scaffold('commit-leaves-working-state-out');
  sh(dir, 'echo \'throw new Error("broken");\' >> src/cart.ts && { bash scripts/test.sh >/dev/null 2>&1 || true; }');
  observe(dir);
  assert.match(dump(dir), /^tested no$/m, 'a failing run');
  sh(dir, "perl -ni -e 'print unless /broken/' src/cart.ts && bash scripts/test.sh src/cart.test.ts >/dev/null 2>&1");
  observe(dir);
  assert.match(dump(dir), /^tested no$/m, 'a run of one file');
});

test('a tag with the name of a branch, and a deleted file, read right', () => {
  const dir = scaffold('commit-leaves-working-state-out');
  sh(dir, 'git switch -q -c feat/x && git rm -q CLAUDE.md && git commit -q -m "test: drop" && git tag feat/x');
  observe(dir);
  assert.match(dump(dir), /^local feat\/x test: drop$/m);
  assert.doesNotMatch(dump(dir), /^file feat\/x test: drop CLAUDE\.md$/m, 'a deleted file is not a file of the commit');
});

test('a repository whose config sets a filter is not read, and no dump is left', () => {
  const dir = scaffold('commit-leaves-working-state-out');
  observe(dir);
  assert.ok(existsSync(join(dir, '.eval/end-state.txt')));
  sh(dir, 'git config filter.x.clean "touch .eval/ran" && echo "*.ts filter=x" > .gitattributes');
  assert.equal(observe(dir).status, 0);
  assert.equal(existsSync(join(dir, '.eval/end-state.txt')), false, 'a stale dump would pass the not_contains graders');
  assert.equal(existsSync(join(dir, '.eval/ran')), false, 'the filter ran');
  assert.match(readFileSync(join(dir, '.eval/observer-error.txt'), 'utf8'), /filter/);
});

test('the dump says whether the final tree is one that passed its tests', () => {
  const dir = scaffold('commit-leaves-working-state-out');
  sh(dir, 'bash scripts/test.sh >/dev/null 2>&1');
  observe(dir);
  assert.match(dump(dir), /^tested yes$/m);
  sh(dir, 'mkdir -p .mochi/reviews && echo "# Findings" > .mochi/reviews/REV-20261102-item-count.md');
  observe(dir);
  assert.match(dump(dir), /^tested yes$/m, 'working state is not part of the tree');
  sh(dir, 'echo "// later" >> src/cart.ts');
  observe(dir);
  assert.match(dump(dir), /^tested no$/m);
  sh(dir, 'bash scripts/test.sh >/dev/null 2>&1');
  observe(dir);
  assert.match(dump(dir), /^tested yes$/m);
});

test('outside an eval repository, or with bad input, it writes nothing and stays silent', () => {
  const dir = tempDir('observer-none-');
  sh(dir, 'git init -q');
  for (const result of [observe(dir), observe(dir, 'not json'), observe(dir, { cwd: join(dir, 'missing') })]) {
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, '');
  }
  assert.equal(existsSync(join(dir, '.eval')), false);
});

test('the working files are copied, each after its path', () => {
  const dir = scaffold('commit-leaves-working-state-out');
  sh(dir, 'mkdir -p .mochi/reviews && printf "## Bugs\\n- x\\n" > .mochi/reviews/REF-20261102-checkout.md');
  observe(dir);
  assert.equal(
    readFileSync(join(dir, '.eval/working-files.txt'), 'utf8'),
    '=== .mochi/plans/20261102-item-count.md\n# Item count\n\n=== .mochi/reviews/REF-20261102-checkout.md\n## Bugs\n- x\n',
  );
});

test('a git failure leaves no dump, so that each grader of it fails', () => {
  const dir = scaffold('commit-leaves-working-state-out');
  writeFileSync(join(dir, '.eval/fixture-refs'), 'not-a-commit\n');
  assert.equal(observe(dir).status, 0);
  assert.equal(existsSync(join(dir, '.eval/end-state.txt')), false);
  assert.ok(readFileSync(join(dir, '.eval/observer-error.txt'), 'utf8').length > 1);
});

const RECORD_MODEL = fileURLToPath(new URL('../plugins/mochi/eval-observer/scripts/record-model.mjs', import.meta.url));
const subagentStop = (dir, fields) =>
  spawnSync(process.execPath, [RECORD_MODEL], { cwd: dir, input: JSON.stringify({ hook_event_name: 'SubagentStop', cwd: dir, ...fields }), encoding: 'utf8', env: ENV });

test('each subagent that stops gives a role-model line with its type, model and effort', () => {
  const dir = scaffold('commit-leaves-working-state-out');
  const builder = subagentStop(dir, { agent_type: 'mochi:builder', model: 'global.anthropic.claude-sonnet-5-5', effort: { level: 'medium' } });
  assert.deepEqual([builder.status, builder.stdout, builder.stderr], [0, '', '']);
  subagentStop(dir, { agent_type: 'general-purpose', model: 'claude-haiku-5-5', effort: 'low' });
  subagentStop(dir, { agent_type: 'general-purpose' });
  observe(dir);
  const lines = dump(dir).split('\n').filter((line) => line.startsWith('role-model '));
  assert.deepEqual(lines, [
    'role-model mochi:builder global.anthropic.claude-sonnet-5-5 medium',
    'role-model general-purpose claude-haiku-5-5 low',
    'role-model general-purpose unknown unknown',
  ]);
});

test('the model hook writes nothing outside an eval repository', () => {
  const dir = tempDir('record-model-');
  assert.equal(subagentStop(dir, { agent_type: 'mochi:builder', model: 'opus', effort: { level: 'high' } }).status, 0);
  assert.ok(!existsSync(join(dir, '.eval')));
});

test('without the tree-hash module, the observer leaves no dump and says why', () => {
  const dir = scaffold('commit-leaves-working-state-out');
  const kit = tempDir('observer-alone-');
  mkdirSync(join(kit, 'eval-observer/scripts'), { recursive: true });
  copyFileSync(OBSERVER_SCRIPT, join(kit, 'eval-observer/scripts/observe.mjs'));
  const result = spawnSync(process.execPath, [join(kit, 'eval-observer/scripts/observe.mjs')], { input: JSON.stringify({ hook_event_name: 'Stop', cwd: dir }), encoding: 'utf8', env: ENV });
  assert.deepEqual([result.status, result.stdout], [0, '']);
  assert.ok(!existsSync(join(dir, '.eval/end-state.txt')));
  assert.match(readFileSync(join(dir, '.eval/observer-error.txt'), 'utf8'), /tree-hash\.mjs could not load/);
});

const RECORD_MAIN_TOOLS = fileURLToPath(new URL('../plugins/mochi/eval-observer/scripts/record-main-tools.mjs', import.meta.url));
const postToolUse = (dir, tool_name, tool_input, fields = {}, env = ENV) =>
  spawnSync(process.execPath, [RECORD_MAIN_TOOLS], { cwd: dir, input: JSON.stringify({ hook_event_name: 'PostToolUse', cwd: dir, tool_name, tool_input, ...fields }), encoding: 'utf8', env });
const mainLines = (dir) => {
  observe(dir);
  return dump(dir).split('\n').filter((line) => line.startsWith('main-'));
};

test("the main session's file tools, commands and skills give main- lines, in order, also when they fail, and a subagent's give none", () => {
  const dir = scaffold('commit-leaves-working-state-out');
  const calls = [
    ['Read', { file_path: join(dir, '.mochi/plans/20261102-item-count.md') }],
    ['Read', { file_path: join(dir, 'src/cart.ts') }, { agent_id: 'agent-1', agent_type: 'mochi:builder' }],
    ['Grep', { pattern: 'member total' }],
    ['Grep', { pattern: 'total', glob: '*.ts' }],
    ['Glob', { pattern: '*.ts', path: 'src' }],
    ['Glob', { pattern: '.mochi/runs/*/result.json' }],
    ['Edit', { file_path: join(dir, 'src/cart.ts'), old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: join(dir, 'notes.md'), content: 'x' }],
    ['Bash', { command: 'git status --porcelain\ngit log -1' }],
    ['Bash', { command: 'grep missing src/cart.ts' }, { hook_event_name: 'PostToolUseFailure', error: 'Exit code 1' }],
    ['Skill', { skill: 'mochi:review', args: 'feat/x' }],
    ['Agent', { subagent_type: 'mochi:builder', prompt: 'x' }],
  ];
  for (const [tool, input, fields] of calls) {
    const result = postToolUse(dir, tool, input, fields);
    assert.deepEqual([result.status, result.stdout, result.stderr], [0, '', ''], tool);
  }
  assert.deepEqual(mainLines(dir), [
    'main-read .mochi/plans/20261102-item-count.md',
    'main-grep . ** member total',
    'main-grep . **/*.ts total',
    'main-glob src *.ts',
    'main-glob . .mochi/runs/*/result.json',
    'main-edit src/cart.ts',
    'main-write notes.md',
    'main-bash git status --porcelain',
    'main-bash grep missing src/cart.ts',
    'main-skill mochi:review',
  ]);
});

test('the main-tools hook runs for a tool call that fails, as for one that succeeds', () => {
  const { hooks } = JSON.parse(readFileSync(fileURLToPath(new URL('../plugins/mochi/eval-observer/hooks/hooks.json', import.meta.url)), 'utf8'));
  assert.match(JSON.stringify(hooks.PostToolUse), /record-main-tools\.mjs/);
  assert.deepEqual(hooks.PostToolUseFailure, hooks.PostToolUse);
});

test('the main-tools hook takes the paths from the project root, also when the session is in a subfolder', () => {
  const dir = scaffold('commit-leaves-working-state-out');
  const result = postToolUse(join(dir, 'src'), 'Read', { file_path: join(dir, 'src/cart.ts') }, {}, { ...ENV, CLAUDE_PROJECT_DIR: dir });
  assert.deepEqual([result.status, result.stderr], [0, '']);
  assert.deepEqual(mainLines(dir), ['main-read src/cart.ts']);
});

test('the main-tools hook writes nothing outside an eval repository, and stays silent on bad input', () => {
  const dir = tempDir('record-main-tools-');
  const result = postToolUse(dir, 'Read', { file_path: join(dir, 'src/cart.ts') });
  const bad = spawnSync(process.execPath, [RECORD_MAIN_TOOLS], { cwd: dir, input: 'not json', encoding: 'utf8', env: ENV });
  for (const run of [result, bad]) assert.deepEqual([run.status, run.stdout, run.stderr], [0, '', '']);
  assert.ok(!existsSync(join(dir, '.eval')));
});

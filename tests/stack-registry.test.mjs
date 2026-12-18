// The registry that each stack plugin writes for mochi's scripts, the stack
// check that both share, and who gets a convention from the inject hook.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, sh, tempDir } from './eval-fixture.mjs';
import { readRegistry, registryDir } from '../plugins/mochi/scripts/registry.mjs';

const PLUGINS = fileURLToPath(new URL('../plugins/', import.meta.url));
const TMP = tempDir('registry-tmp-');
let ids = 0;
const id = () => `r${process.pid}-${(ids += 1)}`;

const write = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const run = (plugin, script, input, args = []) => {
  const root = join(PLUGINS, plugin);
  const result = spawnSync(process.execPath, [join(root, 'scripts', script), ...args], {
    input: JSON.stringify(input),
    // The hook's own folder, as Claude Code starts it: a hook that ignored
    // input.cwd would write into the kit, not into the test's folder.
    cwd: input.cwd ?? TMP,
    encoding: 'utf8',
    env: { ...ENV, TMPDIR: TMP, CLAUDE_PLUGIN_ROOT: root },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

// A React + Fluent package in web/, one with react-hook-form and zod in
// forms/, and a package that is not React in api/.
const repo = () => {
  const dir = tempDir('registry-repo-');
  sh(dir, 'git init -q -b main');
  write(join(dir, 'web/package.json'), JSON.stringify({ dependencies: { react: '19', '@fluentui/react-components': '9' } }));
  write(join(dir, 'forms/package.json'), JSON.stringify({ dependencies: { react: '19', '@fluentui/react-components': '9', 'react-hook-form': '7', zod: '4' } }));
  write(join(dir, 'api/package.json'), JSON.stringify({ dependencies: { express: '5' } }));
  write(join(dir, 'py/pyproject.toml'), '[project]\nname = "shipping"\ndependencies = ["fastapi", "SQLAlchemy"]\n');
  return dir;
};

for (const file of ['skill-frontmatter.mjs', 'register.mjs'])
  test(`both stack plugins and the react-stack eval stub keep the same ${file}`, () => {
    const react = readFileSync(join(PLUGINS, 'mochi-react/scripts', file), 'utf8');
    assert.equal(readFileSync(join(PLUGINS, 'mochi-python/scripts', file), 'utf8'), react);
    assert.equal(readFileSync(join(PLUGINS, 'mochi/eval-stubs/react-stack/scripts', file), 'utf8'), react);
  });

test("register writes where mochi's registry reads: the same folder for the same repository", async () => {
  const dir = repo();
  const link = join(realpathSync(tempDir('registry-link-')), 'shop');
  sh(TMP, `ln -s ${JSON.stringify(dir)} ${JSON.stringify(link)}`);
  for (const plugin of ['mochi-react', 'mochi-python', 'mochi/eval-stubs/react-stack']) {
    const { registryDir: written } = await import(join(PLUGINS, plugin, 'scripts/register.mjs'));
    assert.equal(written(dir), registryDir(dir), plugin);
    assert.equal(written(link), registryDir(dir), `${plugin}: a symlinked top folder gives the same key`);
  }
});

test('register: each stack plugin writes its root, stack module and conventions outside the working tree', () => {
  const dir = repo();
  for (const plugin of ['mochi-react', 'mochi-python']) {
    const result = run(plugin, 'register.mjs', { hook_event_name: 'SessionStart', session_id: id(), cwd: join(dir, 'web') });
    assert.deepEqual(result, { status: 0, stdout: '', stderr: '' });
    const entry = JSON.parse(readFileSync(join(registryDir(dir), `${plugin}.json`), 'utf8'));
    assert.equal(entry.plugin, plugin);
    assert.equal(entry.repo, realpathSync.native(dir));
    assert.equal(statSync(join(registryDir(dir), `${plugin}.json`)).mode & 0o777, 0o600);
    assert.equal(entry.root, join(PLUGINS, plugin));
    assert.equal(entry.stack, join(PLUGINS, plugin, 'scripts/stack.mjs'));
    for (const convention of entry.conventions) {
      assert.ok(existsSync(convention.file), convention.file);
      assert.ok(convention.paths.length, convention.skill);
    }
  }
  const react = JSON.parse(readFileSync(join(registryDir(dir), 'mochi-react.json'), 'utf8'));
  assert.deepEqual(react.conventions.find((c) => c.skill === 'forms').requires, ['react-hook-form', 'zod']);
  assert.deepEqual(react.conventions.find((c) => c.skill === 'testing').requires, []);
  assert.equal(statSync(registryDir(dir)).mode & 0o777, 0o700);
  assert.deepEqual(readRegistry(dir).map(({ plugin }) => plugin), ['mochi-python', 'mochi-react'], 'mochi reads what both wrote');
  assert.equal(existsSync(join(dir, '.mochi')), false, 'nothing in the working tree');
  assert.equal(react.checklist, join(PLUGINS, 'mochi-react/checklist/items.json'), 'its checklist, for select-reviewers');
});

test('register: a plugin with checklist/items.json names it, for select-reviewers', async () => {
  const dir = repo();
  const plugin = join(tempDir('registry-plugin-'), 'shop-stack');
  write(join(plugin, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'shop-stack' }));
  write(join(plugin, 'skills/orders/SKILL.md'), '---\nname: orders\npaths:\n  - "src/orders/**"\n---\n# Orders\n');
  write(join(plugin, 'checklist/items.json'), '{ "items": [] }\n');
  const { register } = await import(join(PLUGINS, 'mochi-react/scripts/register.mjs'));
  const entry = JSON.parse(readFileSync(register(dir, plugin), 'utf8'));
  assert.equal(entry.checklist, join(plugin, 'checklist/items.json'));
  assert.deepEqual(entry.conventions.map((c) => c.skill), ['orders']);
});

test('register: outside a git repository it writes nothing and exits 0', () => {
  const dir = tempDir('registry-nogit-');
  assert.deepEqual(run('mochi-react', 'register.mjs', { hook_event_name: 'SessionStart', cwd: dir }), { status: 0, stdout: '', stderr: '' });
  assert.ok(!existsSync(join(dir, '.mochi')));
});

test('appliesTo: the stack of the nearest package, and the packages a convention requires', async () => {
  const dir = repo();
  const react = await import(join(PLUGINS, 'mochi-react/scripts/stack.mjs'));
  const python = await import(join(PLUGINS, 'mochi-python/scripts/stack.mjs'));
  assert.equal(react.appliesTo(join(dir, 'web/src')), true);
  assert.equal(react.appliesTo(join(dir, 'web/src'), ['react-hook-form', 'zod']), false);
  assert.equal(react.appliesTo(join(dir, 'forms/src'), ['react-hook-form', 'zod']), true);
  assert.equal(react.appliesTo(join(dir, 'api/src')), false);
  assert.equal(python.appliesTo(join(dir, 'py/app'), ['sqlalchemy']), true);
  assert.equal(python.appliesTo(join(dir, 'py/app'), ['celery']), false);
  assert.equal(python.appliesTo(join(dir, 'web/src')), false);
});

const read = (plugin, skill, cwd, file, extra = {}) =>
  run(plugin, 'inject-matching-skills.mjs', { hook_event_name: 'PostToolUse', session_id: 'one-session', cwd, tool_name: 'Read', tool_input: { file_path: file }, ...extra }, [skill]);
const injected = (result) => result.stdout !== '' && JSON.parse(result.stdout).hookSpecificOutput.additionalContext.includes('skill applies to');

test('inject: the main session and each subagent that is not a mochi role get a convention once each', () => {
  const dir = repo();
  const file = join(dir, 'web/src/a.test.ts');
  const session = id();
  const as = (extra) => read('mochi-react', 'testing', dir, file, { session_id: session, ...extra });
  assert.ok(injected(as({})), 'the main session');
  assert.ok(!injected(as({})), 'the main session, once');
  assert.ok(injected(as({ agent_id: 'a1', agent_type: 'general-purpose' })), 'a subagent of the same session');
  assert.ok(!injected(as({ agent_id: 'a1', agent_type: 'general-purpose' })), 'that subagent, once');
  assert.ok(injected(as({ agent_id: 'a2', agent_type: 'Explore' })), 'another subagent');
});

test('inject: an agent of the kit gets no convention, the builder and the reviewers alike', () => {
  const dir = repo();
  const file = join(dir, 'web/src/a.test.ts');
  for (const agent_type of ['mochi:builder', 'mochi:049-abject-testament', 'mochi-react:000-tragic-solitude', 'mochi-python:343-guilty-spark'])
    assert.deepEqual(read('mochi-react', 'testing', dir, file, { session_id: id(), agent_id: id(), agent_type }), { status: 0, stdout: '', stderr: '' }, agent_type);
  assert.ok(injected(read('mochi-react', 'testing', dir, file, { session_id: id(), agent_id: id(), agent_type: 'mochiko:helper' })), 'another plugin');
});

test('inject: a convention with required packages loads only where the package has them', () => {
  const dir = repo();
  assert.ok(!injected(read('mochi-react', 'forms', dir, join(dir, 'web/src/a.tsx'), { session_id: id() })));
  assert.ok(injected(read('mochi-react', 'forms', dir, join(dir, 'forms/src/a.tsx'), { session_id: id() })));
  assert.ok(injected(read('mochi-python', 'persistence', dir, join(dir, 'py/app/adapters/orders.py'), { session_id: id() })));
});

test('register runs on resume too, and the conventions are injected only on a new context', () => {
  for (const plugin of ['mochi-react', 'mochi-python', 'mochi/eval-stubs/react-stack']) {
    const groups = JSON.parse(readFileSync(join(PLUGINS, plugin, 'hooks/hooks.json'), 'utf8')).hooks.SessionStart;
    const matcherOf = (script) => groups.find((group) => group.hooks.some((hook) => hook.command.includes(script)))?.matcher;
    assert.equal(matcherOf('register.mjs'), 'startup|resume|clear|compact', plugin);
    if (plugin !== 'mochi/eval-stubs/react-stack') assert.equal(matcherOf('inject-matching-skills.mjs'), 'startup|clear|compact', plugin);
  }
});

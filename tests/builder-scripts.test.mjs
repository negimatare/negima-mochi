// The scripts that give a builder request its facts (pick-standards,
// verification-commands) and tie a verification to a tree (tree-hash).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, sh, tempDir } from './eval-fixture.mjs';

const PLUGINS = fileURLToPath(new URL('../plugins/', import.meta.url));
const SCRIPTS = join(PLUGINS, 'mochi/scripts');

const write = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const node = (cwd, script, args) => {
  const result = spawnSync(process.execPath, [join(SCRIPTS, script), ...args], { cwd, encoding: 'utf8', env: ENV });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};
const git = (dir) => {
  sh(dir, 'git init -q -b main && git config user.name shop && git config user.email shop@example.invalid');
  return realpathSync(dir);
};
const commit = (dir) => sh(dir, 'git add -A && git commit -q -m base');

const block = (lines) => ['```bash', ...lines, '```'].join('\n');

test('tree-hash: the tree of every change without the working state, the same as the observer and the shop test script compute', () => {
  const dir = git(tempDir('tree-'));
  write(join(dir, 'src/cart.ts'), 'export const total = 1;\n');
  commit(dir);
  const hash = () => node(dir, 'tree-hash.mjs', []).stdout.trim();
  const clean = hash();
  assert.equal(clean, sh(dir, 'git rev-parse HEAD^{tree}').trim(), 'a clean tree is the tree of HEAD');
  write(join(dir, '.plans/x.md'), 'plan\n');
  write(join(dir, '.reviews/y.md'), 'review\n');
  write(join(dir, '.mochi/runs/r/01-builder/request.json'), '{}\n');
  assert.equal(hash(), clean, 'the working state counts for nothing');
  assert.equal(readFileSync(join(dir, '.mochi/.gitignore'), 'utf8'), '*\n');
  write(join(dir, 'src/cart.ts'), 'export const total = 2;\n');
  const edited = hash();
  assert.notEqual(edited, clean, 'a change to a tracked file');
  write(join(dir, 'src/new.ts'), 'export const n = 1;\n');
  const added = hash();
  assert.notEqual(added, edited, 'a new file');
  assert.equal(sh(dir, 'git diff --cached --name-only'), '', 'the real index is untouched');
  const manual = sh(dir, 'export GIT_INDEX_FILE=.git/manual.index && git add -A && git rm -r -q --cached --ignore-unmatch .plans .reviews && git write-tree && rm .git/manual.index').trim();
  assert.equal(added, manual, 'the tree that shop-lib.sh computes');
});

test('tree-hash --patch: reversing the patch takes the change out, new files too, and applying it brings it back', () => {
  const dir = git(tempDir('tree-patch-'));
  write(join(dir, 'src/cart.ts'), 'export const total = 1;\n');
  write(join(dir, 'logo.bin'), Buffer.from([0, 1, 2, 255]));
  commit(dir);
  const head = sh(dir, 'git rev-parse HEAD^{tree}').trim();
  write(join(dir, 'src/cart.ts'), 'export const total = 2;\n');
  write(join(dir, 'src/cart.test.ts'), 'test\n');
  write(join(dir, 'logo.bin'), Buffer.from([9, 9, 9]));
  write(join(dir, '.plans/x.md'), 'plan\n');
  const changed = node(dir, 'tree-hash.mjs', ['--patch', '.mochi/changes.patch']).stdout.trim();
  sh(dir, 'git apply -R --binary .mochi/changes.patch');
  assert.equal(node(dir, 'tree-hash.mjs', []).stdout.trim(), head, 'back at head');
  assert.ok(!existsSync(join(dir, 'src/cart.test.ts')), 'the new file is gone');
  assert.ok(existsSync(join(dir, '.plans/x.md')), 'the working state stays');
  sh(dir, 'git apply --binary .mochi/changes.patch');
  assert.equal(node(dir, 'tree-hash.mjs', []).stdout.trim(), changed, 'the change is back');
});

test('tree-hash: outside a git repository it exits 1, and unknown options exit 2', () => {
  assert.equal(node(tempDir('tree-nogit-'), 'tree-hash.mjs', []).status, 1);
  assert.equal(node(tempDir('tree-args-'), 'tree-hash.mjs', ['--patc', 'x']).status, 2);
});

// A root CLAUDE.md with a block and a runtime check, a package with its own
// block, and a package whose CLAUDE.md has none.
const commandsRepo = () => {
  const dir = git(tempDir('commands-'));
  write(join(dir, 'CLAUDE.md'), ['# Shop', '', '## Verification', '', block(['npm test']), '', '## Runtime check', '', block(['node scripts/drive.mjs --out "$OUT"']), ''].join('\n'));
  write(join(dir, 'packages/api/CLAUDE.md'), ['# API', '', '## Verification', '', block(['npm run typecheck', 'npm test']), ''].join('\n'));
  write(join(dir, 'packages/docs/CLAUDE.md'), '# Docs\n\nNo checks.\n');
  write(join(dir, 'src/cart.ts'), 'x\n');
  write(join(dir, 'packages/api/src/orders.ts'), 'x\n');
  return dir;
};
const commands = (dir, ...paths) => JSON.parse(node(dir, 'verification-commands.mjs', paths).stdout);

test('verification-commands: the nearest CLAUDE.md of each path, from its folder, and the runtime check', () => {
  const dir = commandsRepo();
  assert.deepEqual(commands(dir, 'src/cart.ts'), { verify: ['npm test'], runtime: 'node scripts/drive.mjs --out "$OUT"' });
  assert.deepEqual(commands(dir, 'packages/api/src/orders.ts'), { verify: ['cd packages/api && npm run typecheck', 'cd packages/api && npm test'], runtime: null });
  assert.deepEqual(commands(dir, 'src/cart.ts', 'packages/api/src/orders.ts', 'src/new-file.ts'), {
    verify: ['npm test', 'cd packages/api && npm run typecheck', 'cd packages/api && npm test'],
    runtime: 'node scripts/drive.mjs --out "$OUT"',
  });
  assert.deepEqual(commands(dir, 'packages/docs/guide.md'), { verify: [], runtime: null }, 'a nearer CLAUDE.md without a block');
});

test('verification-commands: no path exits 2, and outside a git repository exits 1', () => {
  assert.equal(node(commandsRepo(), 'verification-commands.mjs', []).status, 2);
  assert.equal(node(tempDir('commands-nogit-'), 'verification-commands.mjs', ['x']).status, 1);
});

// A repository with a React package, the CLAUDE.md files on the way, and the
// registry entry that mochi-react's register.mjs writes.
const standardsRepo = async ({ register = true } = {}) => {
  const dir = git(tempDir('standards-'));
  write(join(dir, 'CLAUDE.md'), '# Shop\n');
  write(join(dir, 'web/CLAUDE.md'), '# Web\n');
  write(join(dir, 'web/package.json'), JSON.stringify({ dependencies: { react: '19', '@fluentui/react-components': '9' } }));
  write(join(dir, 'web/src/cart.test.ts'), 'x\n');
  write(join(dir, 'web/src/Cart.tsx'), 'x\n');
  write(join(dir, 'api/package.json'), JSON.stringify({ dependencies: { express: '5' } }));
  write(join(dir, 'api/src/orders.test.ts'), 'x\n');
  commit(dir);
  if (register) {
    const { register: write } = await import(join(PLUGINS, 'mochi-react/scripts/register.mjs'));
    write(dir, join(PLUGINS, 'mochi-react'));
  }
  return dir;
};
const picked = (dir, ...paths) => {
  const result = node(dir, 'pick-standards.mjs', paths);
  assert.equal(result.status, 0, result.stderr);
  return { files: JSON.parse(result.stdout).map((path) => path.replace(`${PLUGINS}`, '<plugins>/').replace(dir, '<repo>')), stderr: result.stderr };
};
const PRINCIPLES = ['<plugins>/mochi/principles/core.md', '<plugins>/mochi/principles/code.md'];

test('pick-standards: the principles, each CLAUDE.md up to the root, and the conventions whose globs and stack match', async () => {
  const dir = await standardsRepo();
  assert.deepEqual(picked(dir, 'web/src/cart.test.ts').files, [
    ...PRINCIPLES,
    '<repo>/web/CLAUDE.md',
    '<repo>/CLAUDE.md',
    '<plugins>/mochi-react/skills/architecture/SKILL.md',
    '<plugins>/mochi-react/skills/testing/SKILL.md',
  ]);
  const component = picked(dir, 'web/src/Cart.tsx').files;
  assert.ok(component.includes('<plugins>/mochi-react/skills/components-and-styling/SKILL.md'));
  assert.ok(!component.includes('<plugins>/mochi-react/skills/forms/SKILL.md'), 'forms needs react-hook-form and zod');
  assert.deepEqual(picked(dir, 'api/src/orders.test.ts').files, [...PRINCIPLES, '<repo>/CLAUDE.md'], 'not a React package');
  assert.ok(picked(dir, 'web').files.includes('<plugins>/mochi-react/skills/testing/SKILL.md'), 'a folder stands for its tracked files');
});

test('pick-standards: no registry, or an entry whose plugin is gone, gives no conventions', async () => {
  const none = await standardsRepo({ register: false });
  const result = picked(none, 'web/src/cart.test.ts');
  assert.deepEqual(result.files, [...PRINCIPLES, '<repo>/web/CLAUDE.md', '<repo>/CLAUDE.md']);
  assert.match(result.stderr, /no stack plugin registered/);
  const gone = await standardsRepo();
  const entry = JSON.parse(readFileSync(join(gone, '.mochi/registry/mochi-react.json'), 'utf8'));
  writeFileSync(join(gone, '.mochi/registry/mochi-react.json'), JSON.stringify({ ...entry, root: '/nowhere', stack: '/nowhere/scripts/stack.mjs' }));
  assert.deepEqual(picked(gone, 'web/src/cart.test.ts').files, [...PRINCIPLES, '<repo>/web/CLAUDE.md', '<repo>/CLAUDE.md']);
});

test('tree-hash: a change of the same size in the same second as the commit still counts', () => {
  for (let run = 0; run < 5; run += 1) {
    const dir = git(tempDir('tree-racy-'));
    write(join(dir, 'a.txt'), '1\n');
    commit(dir);
    write(join(dir, 'a.txt'), '2\n');
    assert.notEqual(node(dir, 'tree-hash.mjs', []).stdout.trim(), sh(dir, 'git rev-parse HEAD^{tree}').trim(), `run ${run}`);
  }
});

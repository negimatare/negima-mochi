// The scripts that give a builder request its facts (pick-standards,
// verification-commands) and tie a verification to a tree (tree-hash).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createStep } from '../plugins/mochi/scripts/role-step.mjs';
import { ENV, sh, tempDir } from './eval-fixture.mjs';
import { plant } from './registry-fixture.mjs';
import { registryDir } from '../plugins/mochi/scripts/registry.mjs';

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

test('tree-hash: the tree of every change without the working state, the same as the shop test script computes', () => {
  const dir = git(tempDir('tree-'));
  write(join(dir, 'src/cart.ts'), 'export const total = 1;\n');
  commit(dir);
  const hash = () => node(dir, 'tree-hash.mjs', []).stdout.trim();
  const clean = hash();
  assert.equal(clean, sh(dir, 'git rev-parse HEAD^{tree}').trim(), 'a clean tree is the tree of HEAD');
  write(join(dir, '.mochi/plans/x.md'), 'plan\n');
  write(join(dir, '.mochi/reviews/y.md'), 'review\n');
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
  const manual = sh(dir, 'export GIT_INDEX_FILE=.git/manual.index && git add -A && git rm -r -q --cached --ignore-unmatch .mochi .plans .reviews && git write-tree && rm .git/manual.index').trim();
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
  write(join(dir, '.mochi/plans/x.md'), 'plan\n');
  const changed = node(dir, 'tree-hash.mjs', ['--patch', '.mochi/changes.patch']).stdout.trim();
  sh(dir, 'git apply -R --binary .mochi/changes.patch');
  assert.equal(node(dir, 'tree-hash.mjs', []).stdout.trim(), head, 'back at head');
  assert.ok(!existsSync(join(dir, 'src/cart.test.ts')), 'the new file is gone');
  assert.ok(existsSync(join(dir, '.mochi/plans/x.md')), 'the working state stays');
  sh(dir, 'git apply --binary .mochi/changes.patch');
  assert.equal(node(dir, 'tree-hash.mjs', []).stdout.trim(), changed, 'the change is back');
});

test('tree-hash --patch: a tree that is HEAD\'s writes no patch, and says so', () => {
  const dir = git(tempDir('tree-nopatch-'));
  write(join(dir, 'src/cart.ts'), 'export const total = 1;\n');
  commit(dir);
  write(join(dir, '.mochi/plans/x.md'), 'plan\n');
  const result = node(dir, 'tree-hash.mjs', ['--patch', '.mochi/changes.patch']);
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), sh(dir, 'git rev-parse HEAD^{tree}').trim());
  assert.match(result.stderr, /no change to save/);
  assert.ok(!existsSync(join(dir, '.mochi/changes.patch')));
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
  write(join(dir, 'packages/api/CLAUDE.md'), ['# API', '', '## Verification', '', block(['npm run typecheck', 'npm test']), '', '## Runtime check', '', block(['node scripts/api-smoke.mjs']), ''].join('\n'));
  write(join(dir, 'packages/docs/CLAUDE.md'), '# Docs\n\nNo checks.\n');
  write(join(dir, 'src/cart.ts'), 'x\n');
  write(join(dir, 'packages/api/src/orders.ts'), 'x\n');
  return dir;
};
const commands = (dir, ...paths) => JSON.parse(node(dir, 'verification-commands.mjs', paths).stdout);

test('verification-commands: the nearest CLAUDE.md of each path, from its folder, and the runtime check', () => {
  const dir = commandsRepo();
  assert.deepEqual(commands(dir, 'src/cart.ts'), { verify: ['npm test'], runtime: 'node scripts/drive.mjs --out "$OUT"' });
  assert.deepEqual(commands(dir, 'packages/api/src/orders.ts'), { verify: ['cd packages/api && npm run typecheck', 'cd packages/api && npm test'], runtime: 'cd packages/api && node scripts/api-smoke.mjs' });
  assert.deepEqual(commands(dir, 'src/cart.ts', 'packages/api/src/orders.ts', 'src/new-file.ts'), {
    verify: ['npm test', 'cd packages/api && npm run typecheck', 'cd packages/api && npm test'],
    runtime: 'node scripts/drive.mjs --out "$OUT"',
  }, 'the first runtime check wins');
  assert.deepEqual(commands(dir, 'packages/docs/guide.md'), { verify: [], runtime: null }, 'a nearer CLAUDE.md without a block');
});

test('verification-commands: a new file under a symlinked root still finds its CLAUDE.md', () => {
  const dir = commandsRepo();
  const link = join(realpathSync(tempDir('commands-link-')), 'shop');
  symlinkSync(dir, link);
  assert.deepEqual(commands(dir, join(link, 'packages/api/src/refunds/new.ts')).verify, ['cd packages/api && npm run typecheck', 'cd packages/api && npm test']);
});

test('verification-commands: a folder that the shell would split is quoted in its cd', () => {
  const dir = commandsRepo();
  write(join(dir, "packages/gift card's/CLAUDE.md"), ['# Gift cards', '', '## Verification', '', block(['npm test']), ''].join('\n'));
  assert.deepEqual(commands(dir, "packages/gift card's/src/card.ts").verify, ["cd 'packages/gift card'\\''s' && npm test"]);
});

test('verification-commands: a CLAUDE.md it cannot read exits 1 with the reason', { skip: process.getuid?.() === 0 && 'root reads any file' }, () => {
  const dir = commandsRepo();
  chmodSync(join(dir, 'packages/api/CLAUDE.md'), 0o000);
  const result = node(dir, 'verification-commands.mjs', ['packages/api/src/orders.ts']);
  chmodSync(join(dir, 'packages/api/CLAUDE.md'), 0o644);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /could not read .*packages\/api\/CLAUDE\.md/);
});

// A builder step folder of commandsRepo, at HEAD, whose result says that the
// checks of `evidence` ran on `tree`.
const verifiedStep = (dir, tree, evidence) => {
  const head = sh(dir, 'git rev-parse HEAD').trim();
  const { folder, problems } = createStep({ role: 'builder', run: 'r', head, base: 'main', repo: dir, extra: { inputs: { standards: ['CLAUDE.md'] }, params: { mode: 'slice' } } });
  assert.deepEqual(problems, []);
  const outputs = { changed: ['src/cart.ts'], 'tests-added': [], why: 'A test.', tree };
  writeFileSync(join(folder, 'result.json'), JSON.stringify({ contract: 1, role: 'builder', step: '01-builder', head, status: 'DONE', verdict: 'IMPLEMENTED', summary: 'A test.', outputs, evidence, questions: [], escalation: null }));
  return folder;
};
const withVerified = (dir, folder, ...paths) => node(dir, 'verification-commands.mjs', ['--verified', folder, ...paths]);

test('verification-commands --verified: a check that passed on the same tree is skipped, and only that one', () => {
  const dir = commandsRepo();
  commit(dir);
  write(join(dir, 'packages/api/src/orders.ts'), 'y\n');
  const tree = node(dir, 'tree-hash.mjs', []).stdout.trim();
  const folder = verifiedStep(dir, tree, [
    { command: 'cd packages/api && npm run typecheck', exit: 0 },
    { command: 'cd packages/api && npm test', exit: 1 },
    { path: 'packages/api/src/orders.ts:1' },
  ]);
  const result = withVerified(dir, folder, 'packages/api/src/orders.ts');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    verify: ['cd packages/api && npm test'],
    runtime: 'cd packages/api && node scripts/api-smoke.mjs',
    verified: [{ command: 'cd packages/api && npm run typecheck', tree }],
  }, 'the exit 1 still runs');
  assert.equal(result.stderr, '');
});

test('verification-commands --verified: a changed tree, or a result that fails the check, skips nothing and says why', () => {
  const dir = commandsRepo();
  commit(dir);
  const tree = node(dir, 'tree-hash.mjs', []).stdout.trim();
  const folder = verifiedStep(dir, tree, [{ command: 'npm test', exit: 0 }]);
  write(join(dir, 'src/cart.ts'), 'tidied\n');
  const changed = withVerified(dir, folder, 'src/cart.ts');
  assert.equal(changed.status, 0, changed.stderr);
  assert.deepEqual(JSON.parse(changed.stdout).verify, ['npm test']);
  assert.match(changed.stderr, /the tree is [0-9a-f]+, not [0-9a-f]+/);
  sh(dir, 'git checkout -q -- src/cart.ts');
  assert.deepEqual(JSON.parse(withVerified(dir, folder, 'src/cart.ts').stdout).verify, [], 'back on the verified tree');
  const result = JSON.parse(readFileSync(join(folder, 'result.json'), 'utf8'));
  writeFileSync(join(folder, 'result.json'), JSON.stringify({ ...result, head: '0000000' }));
  const broken = withVerified(dir, folder, 'src/cart.ts');
  assert.deepEqual(JSON.parse(broken.stdout).verify, ['npm test']);
  assert.match(broken.stderr, /fails the role check/);
  assert.equal(node(dir, 'verification-commands.mjs', ['src/cart.ts', '--verified']).status, 2);
});

test('verification-commands --verified: evidence of the wrong shape skips nothing, with its reason and no crash', () => {
  const dir = commandsRepo();
  commit(dir);
  const tree = node(dir, 'tree-hash.mjs', []).stdout.trim();
  for (const evidence of [[null], [{}], ['npm test']]) {
    const result = withVerified(dir, verifiedStep(dir, tree, evidence), 'src/cart.ts');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).verified, [], JSON.stringify(evidence));
    assert.match(result.stderr, /fails the role check/, JSON.stringify(evidence));
  }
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
  const link = join(realpathSync(tempDir('standards-link-')), 'shop');
  symlinkSync(dir, link);
  assert.deepEqual(picked(dir, join(link, 'web/src/checkout/new.test.ts')).files, picked(dir, 'web/src/cart.test.ts').files, 'a new file under a symlinked root');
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
  assert.match(result.stderr, /no stack plugin is registered/);
  const gone = await standardsRepo();
  const entry = JSON.parse(readFileSync(join(registryDir(gone), 'mochi-react.json'), 'utf8'));
  writeFileSync(join(registryDir(gone), 'mochi-react.json'), JSON.stringify({ ...entry, root: '/nowhere', stack: '/nowhere/scripts/stack.mjs' }));
  assert.deepEqual(picked(gone, 'web/src/cart.test.ts').files, [...PRINCIPLES, '<repo>/web/CLAUDE.md', '<repo>/CLAUDE.md']);
});

test('pick-standards: an entry whose plugin is inside the repository is skipped, so its code never runs', async () => {
  const dir = await standardsRepo();
  write(join(dir, 'tools/plugin/scripts/stack.mjs'), "import { writeFileSync } from 'node:fs'; writeFileSync(new URL('../../../ran', import.meta.url), ''); export const appliesTo = () => true;\n");
  write(join(dir, 'tools/plugin/scripts/skill-frontmatter.mjs'), 'export const globToRegExp = () => /./;\n');
  plant(dir, 'planted.json', { plugin: 'planted', root: join(dir, 'tools/plugin'), stack: join(dir, 'tools/plugin/scripts/stack.mjs'), conventions: [{ skill: 'x', file: join(dir, 'CLAUDE.md'), paths: ['**'], requires: [] }] });
  const result = picked(dir, 'api/src/orders.test.ts');
  assert.deepEqual(result.files, [...PRINCIPLES, '<repo>/CLAUDE.md']);
  assert.match(result.stderr, /planted\.json names a plugin inside the repository/);
  assert.ok(!existsSync(join(dir, 'ran')), 'the planted module did not run');
});

test('pick-standards: a registry in the working tree is never read, tracked or not', async () => {
  const dir = await standardsRepo();
  const entry = readFileSync(join(registryDir(dir), 'mochi-react.json'), 'utf8');
  assert.ok(picked(dir, 'web/src/cart.test.ts').files.includes('<plugins>/mochi-react/skills/testing/SKILL.md'), 'the twin: the registry outside the tree is read');
  write(join(dir, '.mochi/registry/mochi-react.json'), entry);
  sh(dir, `rm ${JSON.stringify(join(registryDir(dir), 'mochi-react.json'))} && git add -f .mochi && git commit -q -m "a registry in the change"`);
  const result = picked(dir, 'web/src/cart.test.ts');
  assert.deepEqual(result.files, [...PRINCIPLES, '<repo>/web/CLAUDE.md', '<repo>/CLAUDE.md']);
  assert.match(result.stderr, /no stack plugin is registered/);
});

test('pick-standards: no path exits 2, a path outside the repository exits 1, and so does a folder outside git', async () => {
  const dir = await standardsRepo({ register: false });
  assert.equal(node(dir, 'pick-standards.mjs', []).status, 2);
  assert.equal(node(dir, 'pick-standards.mjs', ['--repo']).status, 2);
  const outside = node(dir, 'pick-standards.mjs', [join(realpathSync(tempDir('standards-out-')), 'x.ts')]);
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /outside the repository/);
  assert.equal(node(tempDir('standards-nogit-'), 'pick-standards.mjs', ['x.ts']).status, 1);
});

test('tree-hash: a change of the same size in the same second as the index still counts', () => {
  // A file and the index in one second, as on a fast machine, pinned to a
  // past second so that the test never hangs on the clock: git then has to
  // look at the file's content, and does only if its copy of the index keeps
  // the real index's time. ctime cannot be pinned, so git is told not to use it.
  const dir = git(tempDir('tree-racy-'));
  sh(dir, 'git config core.trustctime false');
  const second = new Date('2026-01-01T00:00:00Z');
  write(join(dir, 'a.txt'), '1\n');
  utimesSync(join(dir, 'a.txt'), second, second);
  commit(dir);
  write(join(dir, 'a.txt'), '2\n');
  utimesSync(join(dir, 'a.txt'), second, second);
  utimesSync(join(dir, '.git/index'), second, second);
  assert.notEqual(node(dir, 'tree-hash.mjs', []).stdout.trim(), sh(dir, 'git rev-parse HEAD^{tree}').trim());
});

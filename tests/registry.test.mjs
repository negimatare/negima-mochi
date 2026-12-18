// The stack registry's folder outside the working tree, and what mochi's
// reader refuses.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, sh, tempDir } from './eval-fixture.mjs';
import { plant } from './registry-fixture.mjs';
import { readRegistry, registryDir, registryRefused } from '../plugins/mochi/scripts/registry.mjs';

const REGISTRY = fileURLToPath(new URL('../plugins/mochi/scripts/registry.mjs', import.meta.url));
const REACT = fileURLToPath(new URL('../plugins/mochi-react/', import.meta.url));
const repo = () => {
  const dir = tempDir('registry-');
  sh(dir, 'git init -q -b main');
  return dir;
};
const entry = { plugin: 'mochi-react', root: REACT, stack: join(REACT, 'scripts/stack.mjs'), conventions: [] };
// The folder that a process with this environment computes.
const folderWith = (env, dir) =>
  spawnSync(process.execPath, ['--input-type=module', '-e', `import { registryDir } from ${JSON.stringify(REGISTRY)}; console.log(registryDir(${JSON.stringify(dir)}));`], { env, encoding: 'utf8' }).stdout.trim();

test('the folder: XDG_STATE_HOME when it is set, else ~/.local/state, also when it is empty', () => {
  const dir = repo();
  const home = tempDir('registry-home-');
  const { XDG_STATE_HOME, ...rest } = ENV;
  const key = registryDir(dir).split('/').pop();
  assert.match(key, /^[0-9a-f]{16}$/);
  assert.equal(folderWith({ ...rest, HOME: home }, dir), join(home, '.local/state/negima-mochi/registry', key));
  assert.equal(folderWith({ ...rest, HOME: home, XDG_STATE_HOME: '' }, dir), join(home, '.local/state/negima-mochi/registry', key));
  assert.equal(folderWith({ ...rest, HOME: home, XDG_STATE_HOME: '/state' }, dir), join('/state/negima-mochi/registry', key));
});

test('an entry for this repository is read; one that names another repository is skipped', () => {
  const dir = repo();
  plant(dir, 'mochi-react.json', entry);
  assert.deepEqual(readRegistry(dir).map(({ plugin }) => plugin), ['mochi-react']);
  plant(dir, 'mochi-react.json', { ...entry, repo: '/elsewhere' });
  assert.deepEqual(readRegistry(dir), []);
});

test('a registry folder that others can write, or a link, is refused', () => {
  const dir = repo();
  plant(dir, 'mochi-react.json', entry);
  assert.equal(registryRefused(dir), null);
  chmodSync(registryDir(dir), 0o775);
  const warnings = [];
  assert.deepEqual(readRegistry(dir, (text) => warnings.push(text)), []);
  assert.match(warnings[0], /can be written by others/);
  chmodSync(registryDir(dir), 0o700);
  assert.equal(readRegistry(dir).length, 1, 'the twin: its own folder is read again');

  const linked = repo();
  const elsewhere = tempDir('registry-elsewhere-');
  mkdirSync(join(registryDir(linked), '..'), { recursive: true });
  symlinkSync(elsewhere, registryDir(linked));
  writeFileSync(join(elsewhere, 'mochi-react.json'), JSON.stringify({ ...entry, repo: realpathSync.native(linked) }));
  assert.match(registryRefused(linked), /is a symbolic link/);
  assert.deepEqual(readRegistry(linked), []);
});

test('an entry file that others can write is skipped, and the others still load', () => {
  const dir = repo();
  plant(dir, 'mochi-react.json', entry);
  const loose = plant(dir, 'loose.json', { ...entry, plugin: 'loose' });
  chmodSync(loose, 0o666);
  assert.deepEqual(readRegistry(dir).map(({ plugin }) => plugin), ['mochi-react']);
});

test('a registry in the working tree is never read', () => {
  const dir = repo();
  mkdirSync(join(dir, '.mochi/registry'), { recursive: true });
  writeFileSync(join(dir, '.mochi/registry/mochi-react.json'), JSON.stringify({ ...entry, repo: realpathSync.native(dir) }));
  assert.deepEqual(readRegistry(dir), []);
  plant(dir, 'mochi-react.json', entry);
  assert.deepEqual(readRegistry(dir).map(({ plugin }) => plugin), ['mochi-react'], 'the twin: the per-user entry is read');
});

// A plugin folder in its own temporary place, with the layout the registry checks.
const fakePlugin = (name, stack = 'export const appliesTo = () => true;\n') => {
  const root = tempDir(`registry-${name}-`);
  mkdirSync(join(root, 'scripts'), { recursive: true });
  writeFileSync(join(root, 'scripts/stack.mjs'), stack);
  writeFileSync(join(root, 'scripts/skill-frontmatter.mjs'), 'export const globToRegExp = () => /./;\n');
  return root;
};

test('an entry whose files cannot be read is skipped with its plugin named, and the other entry survives', () => {
  const dir = repo();
  const hidden = fakePlugin('hidden');
  plant(dir, 'hidden.json', { plugin: 'hidden', root: hidden, stack: join(hidden, 'scripts/stack.mjs'), conventions: [] });
  plant(dir, 'mochi-react.json', entry);
  chmodSync(join(hidden, 'scripts'), 0o000);
  const warnings = [];
  try {
    assert.deepEqual(readRegistry(dir, (text) => warnings.push(text)).map(({ plugin }) => plugin), ['mochi-react']);
  } finally {
    chmodSync(join(hidden, 'scripts'), 0o755);
  }
  assert.match(warnings.join('\n'), /registry: hidden \(hidden\.json\): .*cannot be read/);
});

test('pick-standards skips a plugin whose module throws on import, and keeps the other conventions', () => {
  const dir = repo();
  writeFileSync(join(dir, 'CLAUDE.md'), '# Shop\n');
  writeFileSync(join(dir, 'cart.ts'), 'x\n');
  sh(dir, 'git add -A && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m base');
  const broken = fakePlugin('broken', 'throw new Error("cannot load");\n');
  const good = fakePlugin('good');
  writeFileSync(join(good, 'conv.md'), '# Conv\n');
  plant(dir, 'broken.json', { plugin: 'broken', root: broken, stack: join(broken, 'scripts/stack.mjs'), conventions: [{ skill: 'x', file: join(broken, 'scripts/stack.mjs'), paths: ['**'], requires: [] }] });
  plant(dir, 'good.json', { plugin: 'good', root: good, stack: join(good, 'scripts/stack.mjs'), conventions: [{ skill: 'conv', file: join(good, 'conv.md'), paths: ['**'], requires: [] }] });
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../plugins/mochi/scripts/pick-standards.mjs', import.meta.url)), 'cart.ts'], { cwd: dir, encoding: 'utf8', env: ENV });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /pick-standards: broken: its modules cannot be loaded/);
  assert.ok(JSON.parse(result.stdout).some((path) => path.endsWith('conv.md')), 'the good plugin still gives its convention');
});

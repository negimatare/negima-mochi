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

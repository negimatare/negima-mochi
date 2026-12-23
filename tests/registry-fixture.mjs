// Plants a stack registry entry for a test repository, where register.mjs
// writes it: in the temporary state home of tests/eval-fixture.mjs, which a
// test imports first.
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { registryDir } from '../plugins/mochi/scripts/registry.mjs';

export const plant = (repo, name, entry, { raw } = {}) => {
  const dir = registryDir(repo);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, name);
  writeFileSync(file, raw ?? JSON.stringify({ repo: realpathSync.native(repo), ...entry }), { mode: 0o600 });
  return file;
};

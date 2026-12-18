// The stub's stack check: a package whose package.json depends on react,
// and on each package that a convention requires. mochi's pick-standards.mjs
// calls it through the path that register.mjs writes, as it does for
// mochi-react.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const nearestPackage = (fromDir) => {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) return join(dir, 'package.json');
    if (dirname(dir) === dir) return undefined;
  }
};

export function appliesTo(fromDir, requires = []) {
  const file = nearestPackage(fromDir);
  if (!file) return false;
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
  return ['react', ...requires].every((name) => Boolean(deps[name]));
}

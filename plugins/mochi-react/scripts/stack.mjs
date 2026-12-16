// mochi-react applies only to React + Fluent UI packages, so in a monorepo its
// hooks leave every other package (a Vue app, a Node service) alone.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function nearestPackageDir(fromDir) {
  let dir = fromDir;
  while (!existsSync(join(dir, 'package.json'))) {
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
  return dir;
}

export function packageDependsOn(packageDir, names) {
  if (!packageDir) return false;
  const pkg = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
  return names.every((name) => Boolean(deps[name]));
}

export function isReactFluentPackage(packageDir) {
  return packageDependsOn(packageDir, ['react', '@fluentui/react-components']);
}

// Whether a convention applies to a file in `fromDir`: its package is React
// + Fluent and depends on each of the convention's `requires`. The inject
// hook calls it, and so does mochi's pick-standards.mjs, through the path
// that register.mjs writes: every stack plugin exports it with this
// signature.
export function appliesTo(fromDir, requires = []) {
  const packageDir = nearestPackageDir(fromDir);
  return isReactFluentPackage(packageDir) && packageDependsOn(packageDir, requires);
}

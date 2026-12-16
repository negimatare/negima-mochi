// The real path of a path that may not exist yet, such as a slice's new
// file: the realpath of its nearest existing folder, with the rest joined on.
// A path under a symlinked folder (/tmp and $TMPDIR on macOS) then compares
// with a repository root that `realpathSync` gave.
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

export function realPath(path) {
  const rest = [];
  let dir = resolve(path);
  while (!existsSync(dir) && dirname(dir) !== dir) {
    rest.unshift(basename(dir));
    dir = dirname(dir);
  }
  return join(realpathSync(dir), ...rest);
}

// Whether a path is the folder `root` or inside it: /shop-admin is not
// inside /shop.
export const inside = (root, path) => path === root || path.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);

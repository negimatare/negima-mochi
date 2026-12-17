// The review's own state folders, .reviews/ and .mochi/, are written by the
// kit's scripts and never by a change. A change that brings one (a tracked
// file under it, a tracked symlink at it, or a symlink that sends it
// elsewhere) could plant a findings file that says the review is done, or a
// registry entry that names code to import. So a script never reads from a
// state folder that is not plainly its own.
//
//   hostileState(root, '.reviews')  -> null, or the reason it is not safe
//
// `root` is the repository's top folder. The folder is safe when git tracks
// nothing at or under it in any letter case (on a case-insensitive disk a
// tracked .Mochi/ is .mochi/), and its real path, letter case included, is
// <real root>/<name> (or it does not exist yet). `sub` checks a folder
// inside it the same way, for example '.mochi/registry'. A project must not
// track the kit's state folders. Outside a git repository, only the paths
// are checked.
import { execFileSync } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { join, relative } from 'node:path';

// The native call gives the letter case on the disk; the JS one keeps the
// case it was given.
const realOrNull = (path) => {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
};
const trackedAt = (root, name) => {
  try {
    return execFileSync('git', ['ls-files', '-z', '--', `:(icase)${name}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      .split('\0')
      .filter(Boolean);
  } catch {
    return []; // not a git repository
  }
};

export const hostileState = (root, name, sub = null) => {
  const tracked = trackedAt(root, name);
  if (tracked.length) return `git tracks ${tracked[0]}, and a project must not track the kit's ${name} folder`;
  const realRoot = realOrNull(root) ?? root;
  for (const folder of [name, ...(sub ? [sub] : [])]) {
    const path = join(root, folder);
    let stat = null;
    try {
      stat = lstatSync(path);
    } catch {
      continue; // not there yet: nothing to read
    }
    if (stat.isSymbolicLink()) return `${folder} is a symbolic link`;
    const real = realOrNull(path);
    if (real !== join(realRoot, folder)) return `${folder} is really ${real ? relative(realRoot, real) || '.' : 'nowhere'}`;
  }
  return null;
};

// The kit's one state folder, .mochi/ (with plans/, reviews/ and runs/ in
// it), is written by the kit and never by a change. A change that brings one (a tracked
// file under it, a tracked symlink at it, or a symlink that sends it
// elsewhere) could plant a findings file that says the review is done, or a
// registry entry that names code to import. So a script never reads from a
// state folder that is not plainly its own.
//
//   hostileState(root, '.mochi', '.mochi/reviews')  -> null, or the reason it is not safe
//   ensureMochi(root)        -> null, or the reason: creates .mochi/ and its
//                               .gitignore ("*"), so git ignores every state folder
//   ensureState(root, 'plans') -> null, or the reason: also .mochi/plans/
//   node state-dirs.mjs ensure plans|reviews [--repo <path>]
//                            -> prints the folder, or the reason and exits 1
//
// `root` is the repository's top folder. The folder is safe when git tracks
// nothing at or under it, and its real path, letter case included, is
// <real root>/<name> (or it does not exist yet). "At or under it" is not a
// spelling: a disk may fold letter case or Unicode (.Mochi/, .reviewſ/ are
// .mochi/, .mochi/reviews/ on macOS). So every tracked path counts whose first
// folder is the same file on the disk as <root>/<name> (device and inode),
// or, while that folder does not exist, whose name folds to it in Unicode
// case. `sub` checks a folder inside it the same way, for example
// '.mochi/registry', and `gitOptions` adds options to the git call, for
// example a timeout. A project must not track the kit's state folders.
// Outside a git repository, only the paths are checked; any other git
// error is thrown.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The native call gives the letter case on the disk; the JS one keeps the
// case it was given.
const realOrNull = (path) => {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
};
const statOrNull = (path) => {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
};
const folds = (text) => text.toUpperCase().toLowerCase();
// Every tracked path, with no pathspec, so that no pathspec setting
// (GIT_LITERAL_PATHSPECS, case, Unicode) changes what it matches.
const trackedPaths = (root, options) => {
  try {
    return execFileSync('git', ['--no-literal-pathspecs', '-c', 'core.quotePath=false', 'ls-files', '-z'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 256 << 20,
      ...options,
    })
      .split('\0')
      .filter(Boolean);
  } catch (error) {
    if (/not a git repository/i.test(String(error.stderr ?? ''))) return [];
    throw error;
  }
};
const trackedAt = (root, name, options) => {
  const own = statOrNull(join(root, name));
  const verdicts = new Map();
  const isIt = (first) => {
    if (!verdicts.has(first)) {
      const other = own ? statOrNull(join(root, first)) : null;
      const sameFile = Boolean(own && other && own.dev === other.dev && own.ino === other.ino);
      verdicts.set(first, first === name || sameFile || folds(first) === folds(name));
    }
    return verdicts.get(first);
  };
  return trackedPaths(root, options).filter((path) => isIt(path.split('/')[0]));
};

export const hostileState = (root, name, sub = null, gitOptions = {}) => {
  const tracked = trackedAt(root, name, gitOptions);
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

// .mochi/ and its .gitignore, and no folder in it, so that a caller can
// still see which of its folders exist. Null, or why .mochi/ is not safe.
export const ensureMochi = (root) => {
  const hostile = hostileState(root, '.mochi');
  if (hostile) return hostile;
  mkdirSync(join(root, '.mochi'), { recursive: true });
  const ignore = join(root, '.mochi/.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
  return null;
};

export const STATE = ['plans', 'reviews'];

export const ensureState = (root, sub) => {
  if (!STATE.includes(sub)) throw new Error(`no state folder ${sub}: give ${STATE.join(' or ')}`);
  const hostile = ensureMochi(root) ?? hostileState(root, '.mochi', `.mochi/${sub}`);
  if (hostile) return hostile;
  mkdirSync(join(root, '.mochi', sub), { recursive: true });
  return null;
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, sub, ...rest] = process.argv.slice(2);
  const at = rest.indexOf('--repo');
  if (command !== 'ensure' || !STATE.includes(sub) || (at !== -1 && !rest[at + 1])) {
    console.error(`usage: node state-dirs.mjs ensure ${STATE.join('|')} [--repo <path>]`);
    process.exit(2);
  }
  let root;
  try {
    root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: at === -1 ? process.cwd() : resolve(rest[at + 1]), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    console.error('state-dirs: not inside a git repository');
    process.exit(1);
  }
  const problem = ensureState(root, sub);
  if (problem) {
    console.error(`state-dirs: .mochi/ is not the kit's own (${problem}): nothing is written`);
    process.exit(1);
  }
  console.log(join(root, '.mochi', sub));
}

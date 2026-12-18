// The stack registry: each stack plugin's register.mjs writes its entry at
// the start of a session, so that a script of the mochi plugin, which cannot
// know where another plugin is installed, finds the plugin's conventions,
// checklist and agents. The registry lives outside every working tree, in
// a per-user folder, so that no change to a repository can plant an entry:
//
//   ${XDG_STATE_HOME:-~/.local/state}/negima-mochi/registry/<key>/<plugin>.json
//
// <key> is the first 16 hex characters of the SHA-256 of the real path of
// the repository's top folder, and each entry repeats that path as `repo`.
// The stack plugins' register.mjs keeps the same rule; a test checks that
// both sides agree. A folder that another user owns, or that group or others
// can write, is refused: its entries name code to import.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { inside, realPath } from './real-path.mjs';

export const stateHome = () => process.env.XDG_STATE_HOME || join(homedir(), '.local/state');
export const registryKey = (top) => createHash('sha256').update(realpathSync.native(top)).digest('hex').slice(0, 16);
export const registryDir = (top) => join(stateHome(), 'negima-mochi/registry', registryKey(top));

// Why a registry folder or file must not be read, or null.
const unsafe = (path, { dir }) => {
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    return null;
  }
  if (stat.isSymbolicLink()) return `${path} is a symbolic link`;
  if (dir ? !stat.isDirectory() : !stat.isFile()) return `${path} is not a ${dir ? 'folder' : 'file'}`;
  if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) return `${path} belongs to another user`;
  if (stat.mode & 0o022) return `${path} can be written by others`;
  return null;
};

// null, or why the registry of the repository at `top` is refused. The
// folders from negima-mochi/ down to <key>/ must each be the user's own.
export const registryRefused = (top) => {
  const base = join(stateHome(), 'negima-mochi');
  for (const path of [base, join(base, 'registry'), registryDir(top)]) {
    const problem = unsafe(path, { dir: true });
    if (problem) return problem;
  }
  return null;
};

// The registry's entries that are safe to read, for the repository whose
// top folder is `root`. An entry is skipped when it does not parse, is not
// an object, names another repository, a plugin folder that is gone or
// inside the repository, or modules outside the plugin's folder.
export const readRegistry = (root, warn = () => {}) => {
  const refused = registryRefused(root);
  if (refused) {
    warn(`registry: ${refused}, so the stack registry is not read.`);
    return [];
  }
  const dir = registryDir(root);
  if (!existsSync(dir)) return [];
  const repo = realpathSync.native(root);
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .flatMap((name) => {
      const file = join(dir, name);
      const problem = unsafe(file, { dir: false });
      if (problem) {
        warn(`registry: ${problem}; skipped.`);
        return [];
      }
      let entry;
      try {
        entry = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        warn(`registry: ${name} does not parse; skipped.`);
        return [];
      }
      // An entry that is not an object (JSON null, a number) is skipped on
      // its own, so the other entries are still read.
      if (!entry || typeof entry !== 'object') return [];
      if (entry.repo !== repo) return [];
      if (typeof entry.root !== 'string' || !isAbsolute(entry.root) || !existsSync(entry.root)) return [];
      const plugin = `${typeof entry.plugin === 'string' ? entry.plugin : name} (${name})`;
      // A plugin whose files this process cannot read (a sandbox that hides
      // another plugin's folder) is skipped on its own, with its name, and
      // the other entries still load.
      try {
        const pluginRoot = realpathSync(entry.root);
        const modules = [entry.stack, join(entry.root, 'scripts/skill-frontmatter.mjs')];
        if (inside(repo, pluginRoot) || !modules.every((module) => typeof module === 'string' && isAbsolute(module) && inside(pluginRoot, realPath(module)))) {
          warn(`registry: ${name} names a plugin inside the repository or modules outside its folder; skipped.`);
          return [];
        }
        const unreadable = modules.find((module) => !existsSync(module));
        if (unreadable) {
          warn(`registry: ${plugin}: ${unreadable} cannot be read; its conventions and items are skipped.`);
          return [];
        }
        if (!modules.every((module) => inside(pluginRoot, realpathSync(module)))) {
          warn(`registry: ${name} names a plugin inside the repository or modules outside its folder; skipped.`);
          return [];
        }
      } catch (error) {
        warn(`registry: ${plugin}: its files cannot be read (${error.code ?? error.message}); its conventions and items are skipped.`);
        return [];
      }
      return [entry];
    });
};

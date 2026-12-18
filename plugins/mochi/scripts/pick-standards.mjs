// The standards of a role that writes code, for its request's
// inputs.standards: what it reads before it starts, since a subagent gets
// none of the session's start-up text. For the paths that a slice changes:
// the code principles, each CLAUDE.md from the path's folder up to the
// repository root, and each stack convention that applies to the path.
//
//   node pick-standards.mjs [--repo <path>] <path>...
//
// The conventions come from the registry: each stack plugin writes
// .mochi/registry/<plugin>.json at the start of a session, with its root,
// its stack module and its convention skills (their `paths:` globs and
// required packages). A convention applies to a file when a glob matches
// the file's path from the repository root, and the plugin's own appliesTo()
// says that the file's package is of its stack and has the packages. A
// folder stands for its tracked files. A plugin that is not installed has no
// entry, or one whose root is gone, and gives nothing. The script imports the
// modules that an entry names, so it takes an entry only when its root is an
// absolute path outside the repository, with its modules inside that root:
// a registry file committed to the repository cannot make it run the
// repository's code. (So the kit's own repository, with a stack plugin
// loaded from its plugins/ folder, gets no conventions.)
//
// Prints a JSON array of absolute paths and exits 0; says on stderr when
// there is no registry, and which entries it skipped. A path outside the
// repository exits 1, and so does a folder outside a git repository. Wrong
// arguments exit 2.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inside, realPath } from './real-path.mjs';
import { hostileState } from './state-dirs.mjs';

const PRINCIPLES = ['core.md', 'code.md'].map((name) => fileURLToPath(new URL(`../principles/${name}`, import.meta.url)));

// The registry's entries that are safe to read: also the read-only hook's
// way to find a stack plugin's agents (role-caller.mjs).
export const readRegistry = (root, warn = () => {}) => {
  const dir = join(root, '.mochi/registry');
  // A .mochi/ that a change brought (tracked, or a link elsewhere) is not
  // read at all (state-dirs.mjs), before the checks of each entry below.
  const hostile = hostileState(root, '.mochi', '.mochi/registry');
  if (hostile) {
    warn(`pick-standards: .mochi/ is not the kit's own (${hostile}), so its registry is not read.`);
    return [];
  }
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .flatMap((name) => {
      let entry;
      try {
        entry = JSON.parse(readFileSync(join(dir, name), 'utf8'));
      } catch {
        warn(`pick-standards: .mochi/registry/${name} does not parse; skipped.`);
        return [];
      }
      // An entry that is not an object (JSON null, a number) is skipped on
      // its own, so the other entries are still read.
      if (!entry || typeof entry !== 'object') return [];
      if (typeof entry.root !== 'string' || !isAbsolute(entry.root) || !existsSync(entry.root)) return [];
      const pluginRoot = realpathSync(entry.root);
      const modules = [entry.stack, join(entry.root, 'scripts/skill-frontmatter.mjs')];
      if (inside(root, pluginRoot) || !modules.every((file) => typeof file === 'string' && existsSync(file) && inside(pluginRoot, realpathSync(file)))) {
        warn(`pick-standards: .mochi/registry/${name} names a plugin inside the repository or modules outside its root; skipped.`);
        return [];
      }
      return [entry];
    });
};

export async function pickStandards(root, paths, { warn = () => {} } = {}) {
  const picked = new Set(PRINCIPLES);
  const files = new Set();
  for (const path of paths) {
    const abs = realPath(resolve(root, path));
    if (!inside(root, abs)) throw new Error(`${path} is outside the repository ${root}.`);
    const isDir = existsSync(abs) && statSync(abs).isDirectory();
    for (let dir = isDir ? abs : dirname(abs); inside(root, dir); dir = dirname(dir)) {
      if (existsSync(join(dir, 'CLAUDE.md'))) picked.add(join(dir, 'CLAUDE.md'));
      if (dir === root) break;
    }
    if (!isDir) files.add(abs);
    else
      for (const file of execFileSync('git', ['ls-files', '-z', '--', abs], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 }).split('\0').filter(Boolean))
        files.add(join(root, file));
  }
  const entries = readRegistry(root, warn);
  if (!entries.length) warn('pick-standards: no stack plugin registered in .mochi/registry/, so no stack conventions.');
  for (const entry of entries) {
    // The plugin's own modules: its stack check, and its reading of a glob.
    const { appliesTo } = await import(pathToFileURL(entry.stack).href);
    const { globToRegExp } = await import(pathToFileURL(join(entry.root, 'scripts/skill-frontmatter.mjs')).href);
    for (const convention of entry.conventions) {
      const patterns = convention.paths.map(globToRegExp);
      const applies = [...files].some((file) => patterns.some((pattern) => pattern.test(relative(root, file))) && appliesTo(dirname(file), convention.requires));
      if (applies && existsSync(convention.file)) picked.add(convention.file);
    }
  }
  return [...picked];
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--repo');
  if (at !== -1 && !args[at + 1]) {
    console.error('usage: node pick-standards.mjs [--repo <path>] <path>...');
    process.exit(2);
  }
  const paths = at === -1 ? args : args.filter((_, index) => index !== at && index !== at + 1);
  if (!paths.length) {
    console.error('usage: node pick-standards.mjs [--repo <path>] <path>...');
    process.exit(2);
  }
  let root;
  try {
    root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: at === -1 ? process.cwd() : args[at + 1], encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    console.error('pick-standards: not in a git repository.');
    process.exit(1);
  }
  try {
    console.log(JSON.stringify(await pickStandards(realpathSync(root), paths.map((path) => resolve(path)), { warn: (text) => console.error(text) }), null, 2));
  } catch (error) {
    console.error(`pick-standards: ${error.message}`);
    process.exit(1);
  }
}

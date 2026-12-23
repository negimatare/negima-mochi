// The standards of a role that writes code, for its request's
// inputs.standards: what it reads before it starts, since a subagent gets
// none of the session's start-up text. For the paths that a slice changes:
// the code principles, each CLAUDE.md from the path's folder up to the
// repository root, and each stack convention that applies to the path.
//
//   node pick-standards.mjs [--repo <path>] <path>...
//
// The conventions come from the registry (registry.mjs): each stack plugin
// writes its entry at the start of a session, outside the working tree, with its root,
// its stack module and its convention skills (their `paths:` globs and
// required packages). A convention applies to a file when a glob matches
// the file's path from the repository root, and the plugin's own appliesTo()
// says that the file's package is of its stack and has the packages. A
// folder stands for its tracked files. A plugin that is not installed has no
// entry, or one whose root is gone, and gives nothing. The script imports the
// modules that an entry names, so it takes an entry only when its root is an
// absolute path outside the repository, with its modules inside that root:
// an entry cannot make it run the repository's code. (So the kit's own repository, with a stack plugin
// loaded from its plugins/ folder, gets no conventions.)
//
// Prints a JSON array of absolute paths and exits 0; says on stderr when
// there is no registry, and which entries it skipped. A path outside the
// repository exits 1, and so does a folder outside a git repository. Wrong
// arguments exit 2.
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inside, realPath } from './real-path.mjs';
import { readRegistry as readRegistryOf } from './registry.mjs';

const PRINCIPLES = ['core.md', 'code.md'].map((name) => fileURLToPath(new URL(`../principles/${name}`, import.meta.url)));

export { readRegistryOf as readRegistry };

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
  const entries = readRegistryOf(root, warn);
  if (!entries.length) warn('pick-standards: no stack plugin is registered for this repository, so no stack conventions.');
  for (const entry of entries) {
    // The plugin's own modules: its stack check, and its reading of a glob.
    // A plugin whose modules fail to load is skipped on its own.
    try {
      const { appliesTo } = await import(pathToFileURL(entry.stack).href);
      const { globToRegExp } = await import(pathToFileURL(join(entry.root, 'scripts/skill-frontmatter.mjs')).href);
      const found = [];
      for (const convention of entry.conventions ?? []) {
        const patterns = convention.paths.map(globToRegExp);
        const applies = [...files].some((file) => patterns.some((pattern) => pattern.test(relative(root, file))) && appliesTo(dirname(file), convention.requires));
        if (applies && existsSync(convention.file)) found.push(convention.file);
      }
      for (const file of found) picked.add(file);
    } catch (error) {
      warn(`pick-standards: ${entry.plugin ?? 'a stack plugin'}: its modules cannot be loaded (${error.code ?? error.message}); its conventions are skipped.`);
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

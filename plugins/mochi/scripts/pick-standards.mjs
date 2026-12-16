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
// entry, or one whose root is gone, and gives nothing.
//
// Prints a JSON array of absolute paths and exits 0; says on stderr when
// there is no registry. Outside a git repository it exits 1. Wrong arguments
// exit 2.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PRINCIPLES = ['core.md', 'code.md'].map((name) => fileURLToPath(new URL(`../principles/${name}`, import.meta.url)));

const registry = (root) => {
  const dir = join(root, '.mochi/registry');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .flatMap((name) => {
      try {
        const entry = JSON.parse(readFileSync(join(dir, name), 'utf8'));
        return existsSync(entry.stack) && existsSync(join(entry.root, 'scripts/skill-frontmatter.mjs')) ? [entry] : [];
      } catch {
        return [];
      }
    });
};

export async function pickStandards(root, paths, { warn = () => {} } = {}) {
  const picked = new Set(PRINCIPLES);
  const files = new Set();
  for (const path of paths) {
    const abs = existsSync(path) ? realpathSync(path) : resolve(root, path);
    const isDir = existsSync(abs) && statSync(abs).isDirectory();
    for (let dir = isDir ? abs : dirname(abs); dir.startsWith(root); dir = dirname(dir)) {
      if (existsSync(join(dir, 'CLAUDE.md'))) picked.add(join(dir, 'CLAUDE.md'));
      if (dir === root) break;
    }
    if (!isDir) files.add(abs);
    else
      for (const file of execFileSync('git', ['ls-files', '-z', '--', abs], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 }).split('\0').filter(Boolean))
        files.add(join(root, file));
  }
  const entries = registry(root);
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
  console.log(JSON.stringify(await pickStandards(realpathSync(root), paths.map((path) => (isAbsolute(path) ? path : resolve(path))), { warn: (text) => console.error(text) }), null, 2));
}

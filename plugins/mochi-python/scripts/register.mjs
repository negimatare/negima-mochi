// SessionStart: writes this plugin's entry in the mochi registry,
// ${XDG_STATE_HOME:-~/.local/state}/negima-mochi/registry/<key>/<plugin>.json,
// outside every working tree, so that a script of the mochi plugin,
// which cannot know where another plugin is installed, can find this
// plugin's conventions: pick-standards.mjs gives them to a role in its
// request. The entry has the plugin's root, its stack module, each
// convention skill with its `paths:` globs and required packages, and
// `checklist`, its checklist/items.json for select-reviewers.mjs, when it has
// one. A plugin that is not installed writes nothing, so its conventions
// never match. An entry is never removed: a plugin that is disabled but still
// on disk keeps its entry, and its conventions, until its folder is gone.
// <key> is the first 16 hex characters of the SHA-256 of the real path of
// the repository's top folder, which the entry repeats as `repo`: the rule
// of mochi's scripts/registry.mjs, which reads it. The folders are the
// user's own (mode 0700), and the entry is mode 0600. It writes nothing
// outside a git repository. It always exits 0 and prints nothing.
// mochi-react, mochi-python and the eval stub react-stack keep the same
// copy of this file.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSkill } from './skill-frontmatter.mjs';

function registryEntry(root) {
  const { name } = JSON.parse(readFileSync(join(root, '.claude-plugin/plugin.json'), 'utf8'));
  const skills = join(root, 'skills');
  const conventions = readdirSync(skills)
    .filter((skill) => existsSync(join(skills, skill, 'SKILL.md')))
    .sort()
    .map((skill) => {
      const file = join(skills, skill, 'SKILL.md');
      const { paths, requires } = readSkill(file);
      return { skill, file, paths, requires };
    })
    .filter(({ paths, requires }) => paths.length && requires);
  const checklist = join(root, 'checklist/items.json');
  return { plugin: name, root, stack: join(root, 'scripts/stack.mjs'), conventions, ...(existsSync(checklist) && { checklist }) };
}

// The registry folder of the repository whose top folder is `top`.
export function registryDir(top) {
  const key = createHash('sha256').update(realpathSync.native(top)).digest('hex').slice(0, 16);
  return join(process.env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'negima-mochi/registry', key);
}

export function register(cwd, root) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' });
  if (top.status !== 0) return undefined;
  const repo = realpathSync.native(top.stdout.trim());
  const entry = { ...registryEntry(root), repo };
  const dir = registryDir(repo);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${entry.plugin}.json`);
  // A rename, so that a script that reads the registry never sees half a file.
  writeFileSync(`${file}.${process.pid}`, `${JSON.stringify(entry, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.${process.pid}`, file);
  return file;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    register(input.cwd, process.env.CLAUDE_PLUGIN_ROOT);
  } catch {}
}

// SessionStart: writes this plugin's entry in the mochi registry,
// <repo>/.mochi/registry/<plugin>.json, so that a script of the mochi plugin,
// which cannot know where another plugin is installed, can find this
// plugin's conventions: pick-standards.mjs gives them to a role in its
// request. The entry has the plugin's root, its stack module, each
// convention skill with its `paths:` globs and required packages, and
// `checklist`, its checklist/items.json for select-reviewers.mjs, when it has
// one. A plugin that is not installed writes nothing, so its conventions
// never match. An entry is never removed: a plugin that is disabled but still
// on disk keeps its entry, and its conventions, until its folder is gone.
// It writes .mochi/.gitignore with "*" when it is missing, and nothing
// outside a git repository. It always exits 0 and prints nothing.
// mochi-react and mochi-python keep the same copy of this file.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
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

export function register(cwd, root) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' });
  if (top.status !== 0) return undefined;
  const entry = registryEntry(root);
  const dir = join(top.stdout.trim(), '.mochi/registry');
  mkdirSync(dir, { recursive: true });
  const ignore = join(dir, '../.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
  const file = join(dir, `${entry.plugin}.json`);
  // A rename, so that a script that reads the registry never sees half a file.
  writeFileSync(`${file}.${process.pid}`, `${JSON.stringify(entry, null, 2)}\n`);
  renameSync(`${file}.${process.pid}`, file);
  return file;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    register(input.cwd, process.env.CLAUDE_PLUGIN_ROOT);
  } catch {}
}

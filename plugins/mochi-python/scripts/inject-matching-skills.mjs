// A skill's `paths:` only makes it available; Claude may still not load it.
// This hook adds the full text of the skill its argument names. hooks.json
// runs it once per skill, since Claude Code cuts a hook's context past 10,000
// characters to a short preview. A session that opens in a FastAPI project
// gets the skill up front. A session opened elsewhere, such as a monorepo
// root, gets it when Claude reads or writes a file its `paths:` match, or when
// a Bash command, also one that fails, is about such a project. A command can
// name a folder or a glob and no single file, so `paths:` do not count there.
// Each skill is added once per session, and again after compaction.
// A subagent gets each skill once too: the marker is keyed by its agent_id.
// A subagent of the kit's own plugins (agent_type mochi:, mochi-react: or
// mochi-python:, such as the builder or a reviewer) gets none: a mochi role
// takes its standards from its request only, so that what it sees does not
// depend on the file it reads first.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { foldersOfBashCall } from './bash-call.mjs';
import { globToRegExp, readSkill } from './skill-frontmatter.mjs';
import { appliesTo, nearestProjectDir } from './stack.mjs';

const name = process.argv[2];
const input = JSON.parse(readFileSync(0, 'utf8'));
if (/^mochi(-react|-python)?:/.test(input.agent_type ?? '')) process.exit(0);
const marker = join(tmpdir(), `negima-python-skill-${input.agent_id ?? input.session_id}-${name}`);

const atStart = input.hook_event_name === 'SessionStart';
if (atStart) rmSync(marker, { force: true });
else if (existsSync(marker)) process.exit(0);

const skillFile = join(process.env.CLAUDE_PLUGIN_ROOT, 'skills', name, 'SKILL.md');
// A library's conventions load only in packages that use the library.
const { body, paths: patterns, requires } = readSkill(skillFile);
if (!requires) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd;
// A folder of a Bash command is a guess: one with a broken manifest is not
// a reason to fail.
const guessApplies = (dir) => {
  try {
    return appliesTo(dir, requires);
  } catch {
    return false;
  }
};
// What the skill applies to, in words for Claude, or undefined for nothing.
const findTarget = () => {
  if (atStart) return appliesTo(input.cwd, requires) ? 'this project' : undefined;
  if (input.tool_name === 'Bash') {
    const dir = foldersOfBashCall(input).find(guessApplies);
    return dir && (relative(root, nearestProjectDir(dir)) || 'this project');
  }
  const file = input.tool_input?.file_path;
  if (!file || !appliesTo(dirname(file), requires)) return undefined;
  const path = relative(root, file);
  return patterns.some((pattern) => globToRegExp(pattern).test(path)) ? path : undefined;
};
const target = findTarget();
if (!target) process.exit(0);

writeFileSync(marker, '');
// The Skill tool resolves `${CLAUDE_PLUGIN_ROOT}` in a skill; this hook does
// too. A replacer function keeps a `$` in the path as it is.
process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: input.hook_event_name,
      additionalContext: `The mochi-python \`${name}\` skill applies to ${target}. Follow it, even where nearby code does otherwise:\n\n${body.trim().replaceAll('${CLAUDE_PLUGIN_ROOT}', () => process.env.CLAUDE_PLUGIN_ROOT)}`,
    },
  }),
);

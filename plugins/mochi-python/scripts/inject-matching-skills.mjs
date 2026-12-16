// A skill's `paths:` only makes it available; Claude may still not load it.
// This hook adds the full text of the skill its argument names. hooks.json
// runs it once per skill, since Claude Code cuts a hook's context past 10,000
// characters to a short preview. A session that opens in a FastAPI project
// gets the skill up front, since Claude also reads files through Bash, where
// no path is visible to a hook. A session opened elsewhere, such as a monorepo
// root, gets it when Claude reads or writes a file its `paths:` match. Each
// skill is added once per session, and again after compaction.
// A subagent gets each skill once too: the marker is keyed by its agent_id.
// A subagent of the kit's own plugins (agent_type mochi:, mochi-react: or
// mochi-python:, such as the builder or a reviewer) gets none: a mochi role
// takes its standards from its request only, so that what it sees does not
// depend on the file it reads first.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { globToRegExp, readSkill } from './skill-frontmatter.mjs';
import { appliesTo } from './stack.mjs';

const name = process.argv[2];
const input = JSON.parse(readFileSync(0, 'utf8'));
if (/^mochi(-react|-python)?:/.test(input.agent_type ?? '')) process.exit(0);
const marker = join(tmpdir(), `negima-python-skill-${input.agent_id ?? input.session_id}-${name}`);

const atStart = input.hook_event_name === 'SessionStart';
if (atStart) rmSync(marker, { force: true });
else if (existsSync(marker)) process.exit(0);

const file = input.tool_input?.file_path;
const fromDir = atStart ? input.cwd : file && dirname(file);
const where = atStart ? 'this project' : relative(process.env.CLAUDE_PROJECT_DIR || input.cwd, file);

const skillFile = join(process.env.CLAUDE_PLUGIN_ROOT, 'skills', name, 'SKILL.md');
// A library's conventions load only in packages that use the library.
const { body, paths: patterns, requires } = readSkill(skillFile);
if (!fromDir || !requires || !appliesTo(fromDir, requires)) process.exit(0);
if (!atStart && !patterns.some((pattern) => globToRegExp(pattern).test(where))) process.exit(0);

writeFileSync(marker, '');
// The Skill tool resolves `${CLAUDE_PLUGIN_ROOT}` in a skill; this hook does
// too. A replacer function keeps a `$` in the path as it is.
process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: input.hook_event_name,
      additionalContext: `The mochi-python \`${name}\` skill applies to ${where}. Follow it, even where nearby code does otherwise:\n\n${body.trim().replaceAll('${CLAUDE_PLUGIN_ROOT}', () => process.env.CLAUDE_PLUGIN_ROOT)}`,
    },
  }),
);

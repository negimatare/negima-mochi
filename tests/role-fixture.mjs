// A repository with role step folders and fake agent transcripts, for the
// tests of role-caller.mjs and the read-only hook. The transcript layout is
// the one Claude Code 2.1.351 wrote in a probe: <session>.jsonl, and each
// agent's own <session>/subagents/agent-<agent_id>.jsonl, whose first line is
// the agent's first message (its prompt, or a fork's skill text).
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStep } from '../plugins/mochi/scripts/role-step.mjs';
import { sh, tempDir } from './eval-fixture.mjs';

export const MOCHI = realpathSync(fileURLToPath(new URL('../plugins/mochi', import.meta.url)));
export const PLUGINS = realpathSync(fileURLToPath(new URL('../plugins', import.meta.url)));

const PARAMS = {
  finder: { mode: 'review', area: { name: 'src', files: ['src/cart.ts'] }, standards: [] },
  'security-reviewer': { mode: 'review', area: { name: 'src', files: ['src/cart.ts'] }, standards: [], boundary: [] },
  verifier: { finding: 'R1-1', claim: { claim: 'x' } },
  'pr-writer': { template: 'pr-body.md' },
  committer: { scope: ['src/cart.ts'], why: 'a fix' },
  builder: { mode: 'slice', standards: [] },
};

// A git repository with one commit, at its real path.
export const repo = (prefix = 'roles-repo-') => {
  const dir = realpathSync(tempDir(prefix));
  sh(dir, 'git init -q -b main && mkdir -p src && echo "export const total = 1;" > src/cart.ts && git add -A && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m init');
  return dir;
};

// A new step folder of `role` in run `run`, with its request.json.
export const step = (dir, role, run = 'r1', params = {}) => {
  const { folder, problems } = createStep({ role, run, head: 'abc1234', base: 'main', repo: dir, extra: { params: { ...PARAMS[role], ...params } } });
  if (problems.length) throw new Error(problems.join('\n'));
  return folder;
};

let agents = 0;
// Hook input of an agent whose transcript's first message is `first` (a
// string, a list of text blocks, or null for no transcript file).
export const agent = (dir, agentType, first, extra = {}) => {
  const id = `a${process.pid.toString(16)}${(agents += 1).toString(16)}`;
  const session = realpathSync(tempDir('roles-session-'));
  const transcript = join(session, 's1.jsonl');
  writeFileSync(transcript, '');
  if (first !== null) {
    mkdirSync(join(session, 's1/subagents'), { recursive: true });
    const line = JSON.stringify({ type: 'user', isSidechain: true, agentId: id, message: { role: 'user', content: first } });
    writeFileSync(join(session, 's1/subagents', `agent-${id}.jsonl`), `${line}\n{"type":"assistant"}\n`);
  }
  return { session_id: 's1', transcript_path: transcript, cwd: dir, agent_id: id, agent_type: agentType, ...extra };
};

// A fork's first message, as a forked skill of the kit gets it.
export const forkMessage = (skill, folder, root = MOCHI) => `Base directory for this skill: ${join(root, 'skills', skill)}\n\n# Role\n\nThe step folder: \`${folder}\`\n`;

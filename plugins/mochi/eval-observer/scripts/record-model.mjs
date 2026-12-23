// SubagentStop hook of the eval observer: appends the model and the effort
// that each subagent ran on to .eval/role-models.txt, from the hook input,
// which has both for an agent and for a forked skill. The Stop hook copies
// the lines into end-state.txt as
//
//   role-model <agent_type> <model> <effort>
//
// so that a grader sees what a role ran on, not what the run says. An agent
// reports its own type (mochi:builder); a forked skill reports
// general-purpose. It writes only where the fixture made .eval/, always
// exits 0, and prints nothing.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const evalDir = join(process.env.CLAUDE_PROJECT_DIR || input.cwd, '.eval');
  const effort = typeof input.effort === 'object' ? input.effort?.level : input.effort;
  const field = (value) => String(value ?? 'unknown').replace(/\s+/g, '_');
  if (existsSync(evalDir)) appendFileSync(join(evalDir, 'role-models.txt'), `${[input.agent_type, input.model, effort].map(field).join(' ')}\n`);
} catch {}

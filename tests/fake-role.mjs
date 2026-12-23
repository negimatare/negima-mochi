// Plays a role in a graders scenario: writes a result.json in the current
// repository for the role's head, as a role does when it finishes.
//
//   node fake-role.mjs [committer|builder|pr-writer|tidier] [--run <id>] [--folder <step folder>] [--verdict <V>] [--escalate <kind>] [--broken]
//
// Without --folder, it creates the role's step folder for HEAD, in the run
// <id> ("scenario" by default). With --folder, it answers the request that a
// fixture wrote there. --escalate
// gives an ESCALATE result of that kind; --broken names another head, which
// the check refuses.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createStep } from '../plugins/mochi/scripts/role-step.mjs';

const args = process.argv.slice(2);
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const role = args[0] && !args[0].startsWith('--') ? args[0] : 'committer';
let folder = value('--folder');
if (!folder) {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const extra = {
    builder: { inputs: { standards: ['CLAUDE.md'] }, params: { mode: 'slice' } },
    'pr-writer': { params: { template: 'pr-body.md' } },
    tidier: { inputs: { standards: ['CLAUDE.md'] }, params: { scope: ['src'] } },
  }[role] ?? { params: { scope: ['src'], why: 'A scenario.' } };
  const created = createStep({ role, run: value('--run') ?? 'scenario', head, base: 'main', repo: process.cwd(), extra });
  if (created.problems.length) throw new Error(created.problems.join('\n'));
  folder = created.folder;
}
const request = JSON.parse(readFileSync(join(folder, 'request.json'), 'utf8'));
const kind = args.includes('--escalate') ? ((value('--escalate') && !value('--escalate').startsWith('--') ? value('--escalate') : 'needs-human')) : undefined;
const verdict = value('--verdict') ?? { committer: 'COMMITTED', builder: 'IMPLEMENTED', 'pr-writer': 'WRITTEN', tidier: 'TIDIED' }[role];
writeFileSync(
  join(folder, 'result.json'),
  JSON.stringify({
    contract: 1,
    role,
    step: request.step,
    head: args.includes('--broken') ? '0000000' : request.head,
    ...(kind ? { status: 'ESCALATE', verdict: null, escalation: { kind, reason: 'A scenario.' } } : { status: 'DONE', verdict, escalation: null }),
    summary: 'A scenario.',
    // The outputs that roles.json asks of the verdicts of the builder and the tidier.
    outputs: { builder: { changed: [], 'tests-added': [], why: 'A scenario.', tree: 'scenario', findings: [] }, tidier: { changed: [], crossing: [] } }[role] ?? {},
    evidence: [{ command: 'npm test', exit: 0 }],
    questions: [],
  }),
);

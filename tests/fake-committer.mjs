// Plays the committer role in a graders scenario: writes the step folder of
// one commit in the current repository, with a result for its head. With
// "--broken", the result names another head, which the check refuses.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createStep } from '../plugins/mochi/scripts/role-step.mjs';

const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const { folder, problems } = createStep({ role: 'committer', run: 'scenario', head, base: 'main', repo: process.cwd(), extra: { params: { scope: ['src'], why: 'A scenario.' } } });
if (problems.length) throw new Error(problems.join('\n'));
const step = folder.split('/').at(-1);
writeFileSync(
  join(folder, 'result.json'),
  JSON.stringify({
    contract: 1,
    role: 'committer',
    step,
    head: process.argv.includes('--broken') ? '0000000' : head,
    status: 'DONE',
    verdict: 'COMMITTED',
    summary: '1 commit',
    outputs: {},
    evidence: [{ command: 'git commit --cleanup=strip -F message.txt', exit: 0 }],
    questions: [],
    escalation: null,
  }),
);

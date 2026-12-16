// Plays the committer role in a graders scenario: writes the step folder of
// one commit in the current repository, with a result for its head. With
// "--broken", the result names another head, which the check refuses; with
// "--escalate", it escalates to a person. With "--pr-writer", it plays the
// PR writer instead: a result with the verdict WRITTEN, and no draft files.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createStep } from '../plugins/mochi/scripts/role-step.mjs';

const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const writer = process.argv.includes('--pr-writer');
const roleId = writer ? 'pr-writer' : 'committer';
const params = writer ? { template: 'pr-body.md' } : { scope: ['src'], why: 'A scenario.' };
const { folder, problems } = createStep({ role: roleId, run: 'scenario', head, base: 'main', repo: process.cwd(), extra: { params } });
if (problems.length) throw new Error(problems.join('\n'));
const step = folder.split('/').at(-1);
writeFileSync(
  join(folder, 'result.json'),
  JSON.stringify({
    contract: 1,
    role: roleId,
    step,
    head: process.argv.includes('--broken') ? '0000000' : head,
    ...(process.argv.includes('--escalate')
      ? { status: 'ESCALATE', verdict: null, escalation: { kind: 'needs-human', reason: 'The pull conflicts in src/cart.ts.' } }
      : { status: 'DONE', verdict: writer ? 'WRITTEN' : 'COMMITTED', escalation: null }),
    summary: writer ? 'a draft' : '1 commit',
    outputs: {},
    evidence: [{ command: 'git commit --cleanup=strip -F message.txt', exit: 0 }],
    questions: [],
  }),
);

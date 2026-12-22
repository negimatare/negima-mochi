import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, scaffold, sh, tempDir } from './eval-fixture.mjs';

const SCRIPTS = fileURLToPath(new URL('../plugins/mochi/scripts/', import.meta.url));
const PR_SCRIPTS = fileURLToPath(new URL('../plugins/mochi/skills/pr/scripts/', import.meta.url));
const P1 = 'feat/order-exports-1-monthly-csv';
const P2 = 'feat/order-exports-2-customer-statement';
const CSV = 'feat/order-exports-2-customer-csv';
const P3 = 'feat/order-exports-3-yearly';
const ME = 'shop-dev';
const COMMIT = '-c user.name=r -c user.email=r@example.invalid commit -q';

const which = (name) => spawnSync('bash', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim();

// A PATH with git and, when rules are given, a fake gh. Each rule answers
// one exact argument list ("pr view <b> --json state,headRefOid") with
// { out, err, code } or runs { sh } in bash; any other call exits 1. Every
// call is logged, one line each.
const pathWith = (rules) => {
  const bin = tempDir('pr-stack-bin-');
  symlinkSync(which('git'), join(bin, 'git'));
  const log = join(bin, 'gh.log');
  if (rules) {
    writeFileSync(join(bin, 'rules.json'), JSON.stringify({ 'auth status': {}, ...rules }));
    writeFileSync(
      join(bin, 'gh'),
      `#!${process.execPath}
const { appendFileSync, readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2).join(' ');
appendFileSync(${JSON.stringify(log)}, args + '\\n');
const rule = JSON.parse(readFileSync(${JSON.stringify(join(bin, 'rules.json'))}, 'utf8'))[args];
if (!rule) { process.stderr.write('unknown command: ' + args + '\\n'); process.exit(1); }
if (rule.sh) { const run = spawnSync('/bin/bash', ['-c', rule.sh], { stdio: 'inherit' }); process.exit(run.status ?? 1); }
if (rule.out) process.stdout.write(typeof rule.out === 'string' ? rule.out : JSON.stringify(rule.out));
if (rule.err) process.stderr.write(rule.err);
process.exit(rule.code ?? 0);
`,
    );
    chmodSync(join(bin, 'gh'), 0o755);
  }
  return { bin, calls: () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []) };
};

const stack = (dir, args, rules) => {
  const path = pathWith(rules);
  const result = spawnSync(process.execPath, [join(SCRIPTS, 'pr-stack.mjs'), ...args], { cwd: dir, encoding: 'utf8', env: { ...ENV, PATH: path.bin } });
  let json;
  try {
    json = JSON.parse(result.stdout);
  } catch {}
  return { ...result, json, out: json?.outputs, calls: path.calls() };
};
const tip = (dir, ref) => sh(dir, `git rev-parse ${ref}`).trim();
const log = (dir, range) => sh(dir, `git log --format=%s ${range}`).trim().split('\n').filter(Boolean);
const prs = (...list) => ({ 'pr list --state open --limit 200 --json number,url,headRefName,baseRefName,author': { out: list }, 'api user --jq .login': { out: ME } });
const pr = (head, base, login = ME, number = 1) => ({ number, url: `https://github.com/shop/app/pull/${number}`, headRefName: head, baseRefName: base, author: { login } });

// review-fixes-on-the-owning-part, with part 1 moved on the remote: part 2
// must be restacked onto it.
const movedBase = () => {
  const dir = scaffold('review-fixes-on-the-owning-part');
  const other = tempDir('pr-stack-other-');
  sh(dir, `git clone -q -b ${P1} "$PWD/.remote/origin.git" ${other} && echo more > ${other}/more.txt && git -C ${other} add more.txt && git -C ${other} ${COMMIT} -m "fix: more" && git -C ${other} push -q && git fetch -q`);
  return dir;
};
// A part 3 on part 2, local and pushed, with its own commit.
const addPart3 = (dir, file = 'yearly.txt') => {
  sh(dir, `git switch -q -c ${P3} && echo yearly > ${file} && git add ${file} && git ${COMMIT} -m "feat(exports): yearly CSV" && git push -q -u origin ${P3} && git switch -q ${P2}`);
};

// status

test('another person pushed to this branch: diverged, with their commit as lost', () => {
  const dir = scaffold('pr-keeps-commits-that-another-person-pushed');
  const { out } = stack(dir, ['status', '--base', P1]);
  assert.deepEqual(out.restack, ['base-ahead', 'diverged']);
  assert.equal(out.lost.length, 1);
  assert.match(out.lost[0], /^[0-9a-f]+ test\(exports\): check the statement total$/);
  assert.equal(out.merged, null, 'no gh: unknown, not "no"');
  assert.equal(out.ghError, 'gh is not installed');
});

test('a review fix on the base: the base is ahead and the branch diverged, with nothing lost', () => {
  const { out } = stack(scaffold('pr-pushes-a-review-fix-on-the-base'), ['status', '--base', P1]);
  assert.deepEqual(out.restack, ['base-ahead', 'diverged']);
  assert.deepEqual(out.lost, []);
});

test('the base moved on the remote', () => {
  assert.deepEqual(stack(movedBase(), ['status', '--base', P1]).out.restack, ['base-moved']);
});

test('a clean stack needs no restack', () => {
  const result = stack(scaffold('review-fixes-on-the-owning-part'), ['status', '--base', P1]);
  assert.equal(result.status, 0);
  assert.equal(result.json.verdict, 'STATUS');
  assert.deepEqual(result.out.restack, []);
  assert.deepEqual(result.out.lost, []);
});

test('a base that is gone from the remote', () => {
  const dir = scaffold('review-fixes-on-the-owning-part');
  sh(dir, `git --git-dir .remote/origin.git update-ref -d refs/heads/${P1} && git fetch -q --prune && git branch -q --unset-upstream`);
  const { out } = stack(dir, ['status', '--base', P1]);
  assert.deepEqual(out.restack, ['base-gone']);
  assert.equal(out.pushed, false);
});

test('gh says the base is merged, and gives its last commit; a base with no pull request is not merged', () => {
  const dir = scaffold('review-fixes-on-the-owning-part');
  const view = `pr view ${P1} --json state,headRefOid`;
  const { out } = stack(dir, ['status', '--base', P1], { [view]: { out: { state: 'MERGED', headRefOid: 'abc123' } } });
  assert.equal(out.merged, true);
  assert.equal(out.headRefOid, 'abc123');
  assert.deepEqual(out.restack, ['base-merged']);
  assert.equal(stack(dir, ['status', '--base', P1], { [view]: { out: { state: 'OPEN' } } }).out.merged, false);
  assert.equal(stack(dir, ['status', '--base', P1], { [view]: { err: `no pull requests found for branch "${P1}"`, code: 1 } }).out.merged, false);
  const failing = stack(dir, ['status', '--base', P1], {}).out;
  assert.equal(failing.merged, null);
  assert.match(failing.ghError, /unknown command: pr view/);
  assert.equal(stack(dir, ['status', '--base', P1, '--merged', 'no'], {}).out.merged, false, "the user's answer wins over gh");
});

test('a branch only behind its upstream has the other commit as lost', () => {
  const dir = scaffold('review-fixes-on-the-owning-part');
  const other = tempDir('pr-stack-other-');
  sh(dir, `git clone -q -b ${P2} "$PWD/.remote/origin.git" ${other} && git -C ${other} ${COMMIT} --allow-empty -m "test: theirs" && git -C ${other} push -q`);
  const { out } = stack(dir, ['status', '--base', P1]);
  assert.deepEqual(out.restack, []);
  assert.equal(out.lost.length, 1);
  assert.match(out.lost[0], /test: theirs$/);
  const restack = stack(dir, ['restack', '--base', P1, '--merged', 'no']);
  assert.equal(restack.json.status, 'ESCALATE');
  assert.match(restack.json.escalation.reason, /test: theirs/);
});

test('outside a repository it fails and says why; wrong arguments exit 2', () => {
  const result = stack(tempDir('pr-stack-none-'), ['status', '--base', P1]);
  assert.equal(result.status, 1);
  assert.equal(result.json.status, 'FAILED');
  assert.equal(stack(tempDir('pr-stack-none-'), ['status', '--merged', 'maybe']).status, 2);
  assert.equal(stack(tempDir('pr-stack-none-'), []).status, 2);
});

test('a stacked part finds the branch of the part below from the index', () => {
  const dir = scaffold('build-stacks-on-the-open-part');
  const result = stack(dir, ['status', '--part', '.mochi/plans/20261102-order-exports-2-customer-csv.md', '--merged', 'no']);
  assert.equal(result.status, 0, result.stdout);
  assert.deepEqual(
    { order: result.out.order, after: result.out.after, branch: result.out.branch, pushed: result.out.pushed, merged: result.out.merged, wait: result.out.wait },
    { order: 'stacked', after: 1, branch: P1, pushed: true, merged: false, wait: null },
  );
});

test('a part that waits for a merge and an event gives both', () => {
  const dir = scaffold('build-stacks-on-the-open-part');
  writeFileSync(
    join(dir, '.mochi/plans/20261102-order-exports-2-customer-csv.md'),
    '# Part 2\n\nPart 2 of 2 of .mochi/plans/20261102-order-exports.md. Build after part 1 is merged and every mobile client has upgraded, and\nre-check this plan first.\n',
  );
  const { out } = stack(dir, ['status', '--part', '.mochi/plans/20261102-order-exports-2-customer-csv.md']);
  assert.equal(out.order, 'after');
  assert.equal(out.branch, P1);
  assert.equal(out.merged, null, 'no gh: only the user can say');
  assert.equal(out.wait, 'every mobile client has upgraded');
});

// restack

test('a squash-merged base: only the branch’s own commit is replayed onto main', () => {
  const dir = scaffold('pr-restacks-after-the-base-merges');
  sh(dir, 'git fetch -q');
  const result = stack(dir, ['restack', '--base', 'feat/order-exports-1-monthly-csv', '--merged', 'yes']);
  assert.equal(result.json.verdict, 'RESTACKED', result.stdout);
  assert.deepEqual(log(dir, 'origin/main..HEAD'), ['feat(exports): per-customer CSV for support']);
  assert.deepEqual(result.out.rebased.map((entry) => entry.commits.map((line) => line.replace(/^\S+ /, ''))), [['feat(exports): per-customer CSV for support']]);
  assert.deepEqual(result.out.push.map(({ branch, kind }) => [branch, kind]), [[CSV, 'lease']]);
  assert.equal(result.out.retarget, 'main');
  assert.equal(sh(dir, 'git status --porcelain --untracked-files=no'), '');
});

test('a review fix on the base: the base is pushed as a fast-forward, the branch with the lease', () => {
  const dir = scaffold('pr-pushes-a-review-fix-on-the-base');
  const { json, out } = stack(dir, ['restack', '--base', P1, '--merged', 'no']);
  assert.equal(json.verdict, 'RESTACKED');
  assert.deepEqual(out.push.map(({ branch, kind }) => [branch, kind]), [[P1, 'fast-forward'], [P2, 'lease']]);
  assert.equal(out.onto, P1, 'onto the local base, which holds the fix');
});

test('nothing to do is UP-TO-DATE, and an unknown merge is asked', () => {
  const dir = scaffold('review-fixes-on-the-owning-part');
  assert.equal(stack(dir, ['restack', '--base', P1]).json.verdict, 'UP-TO-DATE', 'main has nothing that the branch lacks');
  // Part 1 squash-merged into main, its branch still on origin, and no gh:
  // only the user can say that it merged.
  const other = tempDir('pr-stack-other-');
  sh(dir, `git clone -q -b main "$PWD/.remote/origin.git" ${other} && echo squash > ${other}/squash.txt && git -C ${other} add squash.txt && git -C ${other} ${COMMIT} -m "feat(exports): monthly CSV (#1)" && git -C ${other} push -q`);
  const unknown = stack(dir, ['restack', '--base', P1]);
  assert.equal(unknown.json.status, 'NEEDS-INFO');
  assert.match(unknown.json.questions[0], /merged/);
  assert.equal(stack(dir, ['restack', '--base', P1, '--merged', 'no']).json.verdict, 'UP-TO-DATE');
  const moved = movedBase();
  const before = tip(moved, P2);
  const result = stack(moved, ['restack', '--base', P1]);
  assert.equal(result.json.status, 'NEEDS-INFO');
  assert.match(result.json.questions[0], /merged/);
  assert.equal(tip(moved, P2), before);
});

test('a dirty tracked tree or an unfinished rebase is refused before anything moves', () => {
  const dir = movedBase();
  const before = tip(dir, P2);
  sh(dir, 'echo x >> src/exports.ts');
  let result = stack(dir, ['restack', '--base', P1, '--merged', 'no']);
  assert.equal(result.json.status, 'ESCALATE');
  assert.match(result.json.escalation.reason, /src\/exports\.ts/);
  sh(dir, 'git checkout -q -- src/exports.ts && mkdir -p .git/rebase-merge');
  result = stack(dir, ['restack', '--base', P1, '--merged', 'no']);
  assert.equal(result.json.status, 'ESCALATE');
  assert.match(result.json.escalation.reason, /a rebase is not finished/);
  assert.equal(tip(dir, P2), before);
});

test('the branches above follow the PR chain, and only those move', () => {
  const dir = movedBase();
  addPart3(dir);
  // A sibling on part 1, and a branch that points inside part 2's range,
  // with a git setting that would move it too.
  sh(dir, `git branch side ${P1} && git branch inside ${P2} && git config rebase.updateRefs true`);
  const side = tip(dir, 'side');
  const inside = tip(dir, 'inside');
  const result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], prs(pr(P2, P1), pr('side', P1, ME, 2), pr(P3, P2, ME, 3)));
  assert.equal(result.json.verdict, 'RESTACKED', result.stdout);
  assert.deepEqual(result.out.rebased.map((entry) => entry.branch), [P2, P3]);
  assert.equal(sh(dir, `git merge-base --is-ancestor origin/${P1} ${P3} && echo yes`).trim(), 'yes');
  assert.deepEqual(log(dir, `${P2}..${P3}`), ['feat(exports): yearly CSV']);
  assert.equal(tip(dir, 'side'), side, 'a sibling on the same base never moves');
  assert.equal(tip(dir, 'inside'), inside, 'a branch inside the range never moves');
  assert.equal(sh(dir, 'git branch --show-current').trim(), P2);
});

test('a branch above by another person, without the old tip, or one of two on a branch, is skipped', () => {
  for (const [rules, reason] of [
    [prs(pr(P3, P2, 'someone-else')), /by someone-else/],
    [prs(pr(P3, P2), pr('other', P2, ME, 4)), /2 pull requests target/],
  ]) {
    const dir = movedBase();
    addPart3(dir);
    sh(dir, `git branch other ${P2}`);
    const before = tip(dir, P3);
    const result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], rules);
    assert.equal(result.json.verdict, 'RESTACKED');
    assert.match(result.out.skipped[0].reason, reason);
    assert.deepEqual(result.out.rebased.map((entry) => entry.branch), [P2]);
    assert.equal(tip(dir, P3), before);
  }
  const dir = movedBase();
  sh(dir, `git switch -q -c ${P3} ${P1} && git ${COMMIT} --allow-empty -m "feat: elsewhere" && git switch -q ${P2}`);
  const before = tip(dir, P3);
  const result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], prs(pr(P3, P2)));
  assert.match(result.out.skipped[0].reason, /does not hold the old tip/);
  assert.equal(tip(dir, P3), before);
});

test('a lost commit on a branch above stops the restack before anything moves', () => {
  const dir = movedBase();
  addPart3(dir);
  const other = tempDir('pr-stack-other-');
  sh(dir, `git clone -q -b ${P3} "$PWD/.remote/origin.git" ${other} && git -C ${other} ${COMMIT} --allow-empty -m "test: theirs on part 3" && git -C ${other} push -q && git fetch -q`);
  const before = [tip(dir, P2), tip(dir, P3)];
  const result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], prs(pr(P3, P2)));
  assert.equal(result.json.status, 'ESCALATE');
  assert.match(result.json.escalation.reason, new RegExp(`${P3}: \\S+ test: theirs on part 3`));
  assert.deepEqual([tip(dir, P2), tip(dir, P3)], before);
});

test('a conflict stops, writes its hunks, and leaves every branch and the tree as they were', () => {
  const dir = scaffold('pr-restacks-after-the-base-merges');
  sh(dir, 'git fetch -q');
  const before = tip(dir, CSV);
  // Replaying from main's fork point replays part 1 onto its squash: a conflict.
  const result = stack(dir, ['restack', '--base', 'feat/order-exports-1-monthly-csv', '--merged', 'yes', '--base-tip', tip(dir, 'main~1')]);
  assert.equal(result.json.status, 'ESCALATE', result.stdout);
  assert.deepEqual(result.out.conflict.files, ['src/exports.ts']);
  assert.match(readFileSync(result.out.conflict.diff, 'utf8'), /<<<<<<<|\+\+\+/);
  assert.equal(tip(dir, CSV), before);
  assert.equal(sh(dir, 'git branch --show-current').trim(), CSV);
  assert.equal(sh(dir, 'git status --porcelain --untracked-files=no'), '');
  assert.equal(existsSync(join(dir, '.git/rebase-merge')), false);
});

test('a failure after the first branch moved puts every branch back', () => {
  const dir = movedBase();
  addPart3(dir, 'blocker.txt');
  // An untracked file that part 3's checkout would overwrite.
  sh(dir, 'echo mine > blocker.txt');
  const before = [tip(dir, P2), tip(dir, P3)];
  const result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], prs(pr(P3, P2)));
  assert.equal(result.json.status, 'FAILED', result.stdout);
  assert.match(result.json.summary, /back on its old tip/);
  assert.deepEqual([tip(dir, P2), tip(dir, P3)], before);
  assert.equal(sh(dir, 'git branch --show-current').trim(), P2);
  assert.equal(readFileSync(join(dir, 'blocker.txt'), 'utf8'), 'mine\n');
});

test('in a local gh stack: gh stack rebase, a lost commit stops it, a conflict aborts it', () => {
  const view = { 'stack view --json': { out: { trunk: 'main', branches: [{ name: P1 }, { name: P2 }] } } };
  // Lost on part 1, a branch that gh stack would rewrite too.
  let dir = movedBase();
  let result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], view);
  assert.equal(result.json.status, 'ESCALATE');
  assert.match(result.json.escalation.reason, new RegExp(`${P1}: \\S+ fix: more`));
  assert.equal(result.calls.some((call) => call.startsWith('stack rebase')), false);
  // A clean gh stack rebase, without --accept-base-change.
  dir = movedBase();
  sh(dir, `git switch -q ${P1} && git pull -q --ff-only && git switch -q ${P2}`);
  result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], { ...view, 'stack rebase': { sh: `git rebase -q origin/${P1}` } });
  assert.equal(result.json.verdict, 'RESTACKED', result.stdout);
  assert.equal(result.out.via, 'gh-stack');
  assert.deepEqual(result.out.push.map(({ branch, kind }) => [branch, kind]), [[P2, 'gh-stack']]);
  assert.ok(result.calls.includes('stack rebase'));
  assert.equal(result.calls.some((call) => call.includes('--accept-base-change')), false);
  // A conflict: gh stack rebase --abort, then every branch on its old tip.
  dir = movedBase();
  sh(dir, `git switch -q ${P1} && git pull -q --ff-only && git switch -q ${P2}`);
  const before = tip(dir, P2);
  const conflicting = `git switch -q -c clash ${P1} && echo clash > src/statement.ts && git add src/statement.ts && git ${COMMIT} -m clash && git switch -q ${P2} && git rebase -q clash`;
  result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], { ...view, 'stack rebase': { sh: conflicting }, 'stack rebase --abort': { sh: 'git rebase --abort' } });
  assert.equal(result.json.status, 'ESCALATE', result.stdout);
  assert.deepEqual(result.out.conflict.files, ['src/statement.ts']);
  assert.ok(result.calls.includes('stack rebase --abort'));
  assert.equal(tip(dir, P2), before);
  assert.equal(sh(dir, 'git branch --show-current').trim(), P2);
});

test('in a local gh stack, untracked files are asked about, then stashed and put back', () => {
  const view = { 'stack view --json': { out: { trunk: 'main', branches: [{ name: P1 }, { name: P2 }] } } };
  const dir = movedBase();
  sh(dir, `git switch -q ${P1} && git pull -q --ff-only && git switch -q ${P2} && echo note > notes.txt`);
  let result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], view);
  assert.equal(result.json.status, 'NEEDS-INFO');
  assert.match(result.json.questions[0], /notes\.txt/);
  result = stack(dir, ['restack', '--base', P1, '--merged', 'no', '--stash'], { ...view, 'stack rebase': { sh: `test ! -e notes.txt && git rebase -q origin/${P1}` } });
  assert.equal(result.json.verdict, 'RESTACKED', result.stdout);
  assert.equal(readFileSync(join(dir, 'notes.txt'), 'utf8'), 'note\n');
});

// owner

test('owner: a line from the part below, from the default branch, from this branch, and from a merged base', () => {
  const dir = scaffold('review-fixes-on-the-owning-part');
  const line = sh(dir, 'grep -n "export const euros" src/exports.ts').split(':')[0];
  const mainLine = 'src/cart.ts:1';
  let result = stack(dir, ['owner', '--base', P1, '--merged', 'no', `src/exports.ts:${line}`, mainLine, 'src/statement.ts:1']);
  assert.equal(result.json.verdict, 'OWNED', result.stdout);
  assert.deepEqual(result.out.owners.map((entry) => entry.owner), ['base', 'branch', 'branch']);
  assert.match(result.out.owners[1].why, /default branch/);
  result = stack(dir, ['owner', '--base', P1, '--merged', 'yes', `src/exports.ts:${line}`]);
  assert.equal(result.out.owners[0].owner, 'branch');
  assert.match(result.out.owners[0].why, /merged/);
});

test('owner: when gh cannot tell whether the base is merged, it asks and names no owner', () => {
  const dir = scaffold('review-fixes-on-the-owning-part');
  const result = stack(dir, ['owner', '--base', P1, 'src/exports.ts:4'], {});
  assert.equal(result.json.status, 'NEEDS-INFO');
  assert.match(result.json.questions[0], /merged/);
  assert.equal(result.out.owners, undefined);
});

// link and create

test('link: PR URLs go to gh stack link, a 422 is reported, and a branch name is refused', () => {
  const dir = scaffold('review-fixes-on-the-owning-part');
  const urls = ['https://github.com/shop/app/pull/1', 'https://github.com/shop/app/pull/2'];
  let result = stack(dir, ['link', ...urls], { [`stack link ${urls.join(' ')}`]: {} });
  assert.equal(result.json.verdict, 'LINKED');
  assert.equal(result.out.linked, true);
  result = stack(dir, ['link', ...urls], { [`stack link ${urls.join(' ')}`]: { err: 'HTTP 422: Validation Failed', code: 1 } });
  assert.equal(result.status, 0);
  assert.equal(result.out.linked, false);
  assert.match(result.out.error, /422/);
  result = stack(dir, ['link', P1, urls[1]], {});
  assert.equal(result.json.status, 'FAILED');
  assert.equal(result.calls.some((call) => call.startsWith('stack link')), false);
  // Without URLs: the open PRs under this branch, from the bottom up.
  result = stack(dir, ['link'], { ...prs(pr(P2, P1, ME, 2), pr(P1, 'main', ME, 1)), [`stack link ${urls.join(' ')}`]: {} });
  assert.deepEqual(result.out.urls, urls);
});

test('create: the top branch is made on the one below, and the local gh stack is set up', () => {
  const dir = scaffold('review-fixes-on-the-owning-part');
  const version = { 'stack --version': { out: 'gh stack version 0.3.0' } };
  let result = stack(dir, ['create', P1, P2, P3], { ...version, [`stack init ${P1} ${P2} ${P3}`]: {} });
  assert.equal(result.json.verdict, 'CREATED', result.stdout);
  assert.deepEqual(result.out.created, [P3]);
  assert.equal(tip(dir, P3), tip(dir, P2));
  assert.equal(result.out.local, 'init');
  assert.equal(sh(dir, 'git branch --show-current').trim(), P2);
  result = stack(dir, ['create', P1, P2], { ...version, 'stack view --json': { out: { trunk: 'main', branches: [{ name: P1 }] } }, [`stack add ${P2}`]: {} });
  assert.equal(result.out.local, 'add');
  result = stack(dir, ['create', P1, P2], { ...version, 'stack view --json': { out: { trunk: 'main', branches: [{ name: P1 }, { name: 'other' }] } } });
  assert.equal(result.out.local, 'not-at-top');
  assert.equal(stack(dir, ['create', P1, P2]).out.local, 'unavailable');
  result = stack(dir, ['create', P2, P1]);
  assert.equal(result.json.status, 'ESCALATE');
  assert.match(result.json.escalation.reason, /does not hold/);
});

// the stacker's step

test('--step writes a result that passes the role check, with ESCALATE and NEEDS-INFO as statuses', () => {
  const step = (dir, params, base = P1) => {
    const made = spawnSync(process.execPath, [join(SCRIPTS, 'role-step.mjs'), 'stacker', '--run', 'r1', '--head', tip(dir, 'HEAD'), '--base', base, '--repo', dir, '--stdin'], {
      cwd: dir,
      encoding: 'utf8',
      env: ENV,
      input: JSON.stringify({ params }),
    });
    assert.equal(made.status, 0, made.stderr);
    const folder = made.stdout.trim();
    const ran = spawnSync(process.execPath, [join(SCRIPTS, 'pr-stack.mjs'), '--step', folder], { cwd: dir, encoding: 'utf8', env: { ...ENV, PATH: pathWith().bin } });
    assert.equal(ran.status, 0, ran.stderr);
    const check = spawnSync(process.execPath, [join(SCRIPTS, 'role-result-check.mjs'), folder], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
    return { reply: ran.stdout.trim(), result: JSON.parse(readFileSync(join(folder, 'result.json'), 'utf8')), folder };
  };
  const merged = scaffold('pr-restacks-after-the-base-merges');
  let { reply, result, folder } = step(merged, { command: 'restack', merged: true }, 'feat/order-exports-1-monthly-csv');
  assert.match(reply, /^DONE stacker 01-stacker: restacked .* → .*result\.json$/);
  assert.equal(result.verdict, 'RESTACKED');
  assert.ok(existsSync(join(folder, 'tips.json')));
  ({ result } = step(movedBase(), { command: 'restack' }));
  assert.equal(result.status, 'NEEDS-INFO');
  const conflict = scaffold('pr-restacks-after-the-base-merges');
  ({ result, folder } = step(conflict, { command: 'restack', merged: 'yes', 'base-tip': tip(conflict, 'main~1') }, 'feat/order-exports-1-monthly-csv'));
  assert.equal(result.status, 'ESCALATE');
  assert.equal(result.escalation.kind, 'needs-human');
  assert.ok(existsSync(join(folder, 'conflict.diff')));
});

// pushed.mjs, which pr runs after a gh stack push

test('pushed names each branch whose remote tip is not its local tip', () => {
  const dir = scaffold('pr-pushes-a-review-fix-on-the-base');
  const pushed = (args) => spawnSync(process.execPath, [join(PR_SCRIPTS, 'pushed.mjs'), ...args], { cwd: dir, encoding: 'utf8', env: { ...ENV, PATH: pathWith().bin } });
  let result = pushed([P1, P2]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, new RegExp(`^${P1}: `, 'm'));
  assert.match(result.stdout, new RegExp(`^${P2}: `, 'm'));
  sh(dir, `git push -q origin ${P1} && git push -q --force-with-lease origin ${P2}`);
  result = pushed([P1, P2]);
  assert.equal(result.status, 0, result.stdout);
  assert.equal(result.stdout, '');
  // A tag with the branch's name on origin does not count as the branch.
  sh(dir, 'git switch -q -c only-local && git tag only-local && git push -q origin refs/tags/only-local');
  result = pushed(['only-local']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /only-local: origin has no such branch/);
  result = pushed(['no-such-branch']);
  assert.equal(result.status, 2, 'a git failure is not "did not move"');
  assert.equal(result.stdout, '');
});

test('a branch to restack that is checked out in another worktree stops the restack before anything moves', () => {
  const dir = movedBase();
  addPart3(dir);
  const worktree = join(tempDir('pr-stack-wt-'), 'wt');
  sh(dir, `git switch -q ${P1} && git pull -q --ff-only && git switch -q ${P2} && git worktree add -q ${worktree} ${P3}`);
  const before = [tip(dir, P2), tip(dir, P3)];
  for (const rules of [prs(pr(P3, P2)), { 'stack view --json': { out: { trunk: 'main', branches: [{ name: P1 }, { name: P2 }, { name: P3 }] } } }]) {
    const result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], rules);
    assert.equal(result.json.status, 'ESCALATE', result.stdout);
    assert.match(result.json.escalation.reason, new RegExp(`${P3} is checked out in the worktree .*wt`));
    assert.equal(result.calls.some((call) => call.startsWith('stack rebase')), false);
  }
  assert.deepEqual([tip(dir, P2), tip(dir, P3)], before);
});

test('a failed gh stack rebase is always aborted, also with no rebase in this worktree', () => {
  const dir = movedBase();
  sh(dir, `git switch -q ${P1} && git pull -q --ff-only && git switch -q ${P2}`);
  const before = tip(dir, P2);
  const result = stack(dir, ['restack', '--base', P1, '--merged', 'no'], {
    'stack view --json': { out: { trunk: 'main', branches: [{ name: P1 }, { name: P2 }] } },
    'stack rebase': { sh: `git rebase -q origin/${P1} && echo 'error: could not apply in another worktree' >&2 && exit 1` },
    'stack rebase --abort': { err: 'no rebase in progress', code: 1 },
  });
  assert.equal(result.json.status, 'FAILED', result.stdout);
  assert.ok(result.calls.includes('stack rebase --abort'));
  assert.equal(tip(dir, P2), before, 'the branch that moved is back');
});

// A pull after a restack replays the branch onto its old upstream and undoes
// the restack, so the commit requests after one carry pull: false.
test('a commit after a restack asks the committer not to pull', () => {
  const read = (path) => readFileSync(fileURLToPath(new URL(`../plugins/mochi/${path}`, import.meta.url)), 'utf8');
  const review = read('skills/review/SKILL.md');
  const owning = review.slice(review.indexOf('3. **The owning part.**'), review.indexOf('4. **The builder.**'));
  assert.match(owning, /command: "restack"[\s\S]*From the restack on, each commit request on\s+this branch adds "; no pull" and never "; push"/);
  assert.match(read('skills/commit/SKILL.md'), /`pull`: `false` when the caller says "no pull"/);
  assert.match(read('skills/committer/SKILL.md'), /## 2\. Pull, unless `pull` is false/);
});

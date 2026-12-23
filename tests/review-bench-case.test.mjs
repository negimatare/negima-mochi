// The review benchmark's case agrees with itself: its key, its graders and
// the branch it builds. No model call: the fixture runs here, and so do the
// two scripts that decide the review's shape ($0), so a change to the case
// or to those scripts that moves the shape shows before a paid run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readlinkSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CASE = fileURLToPath(new URL('../plugins/mochi/benchmarks/review-finds-the-seeded-bugs-in-a-large-branch/', import.meta.url));
const SCRIPTS = fileURLToPath(new URL('../plugins/mochi/skills/review/scripts/', import.meta.url));
const KEY = JSON.parse(readFileSync(join(CASE, 'key.json'), 'utf8'));
const ENTRIES = [...KEY.bugs, ...KEY.traps];
// The findings file merges two reports on one path when their lines are
// this close (findings-file.mjs), so two key ranges must be further apart.
const MERGE_NEAR = 3;

// A path as the run sees it: the branch's copy when it changes the file.
const treeFile = (path) => (existsSync(join(CASE, 'branch', path)) ? join(CASE, 'branch', path) : join(CASE, 'base', path));
const lineOf = (path, line) => readFileSync(treeFile(path), 'utf8').split('\n')[line - 1] ?? '';

const graderPattern = (name) => {
  const text = readFileSync(join(CASE, 'graders', `${name}.md`), 'utf8');
  return { text, regex: new RegExp(text.match(/^pattern: '(.*)'$/m)[1], 'm') };
};
const rendered = (path, line, suffix = '') => `- [ ] S-4 Important  ${path}:${line} — a claim. Fix: a fix.${suffix}`;

test('the key has 7 bugs, one of them security, and 3 traps, each with a reason and evidence', () => {
  assert.equal(KEY.bugs.length, 7);
  assert.equal(KEY.bugs.filter((bug) => bug.security).length, 1);
  assert.equal(KEY.traps.length, 3);
  for (const entry of ENTRIES) {
    assert.ok(entry.why, `${entry.id} has no why`);
    assert.ok(entry.evidence?.length, `${entry.id} has no evidence`);
  }
});

// Every place a key entry accepts: its own range, then its `also` sites.
const sites = (entry) => [{ path: entry.path, lines: entry.lines, anchor: entry.anchor }, ...(entry.also ?? [])].map((site) => ({ ...site, id: entry.id }));
const SITES = [...ENTRIES, ...(KEY.known ?? [])].flatMap(sites);
const rangeText = (site) => readFileSync(treeFile(site.path), 'utf8').split('\n').slice(site.lines[0] - 1, site.lines[1]).join('\n');

test('each key range holds its anchor, and each piece of evidence is on its line', () => {
  for (const site of SITES) assert.ok(rangeText(site).includes(site.anchor), `${site.id}: "${site.anchor}" is not in ${site.path}:${site.lines.join('-')}`);
  for (const entry of ENTRIES)
    for (const evidence of entry.evidence)
      assert.ok(lineOf(evidence.path, evidence.line).includes(evidence.anchor), `${entry.id}: "${evidence.anchor}" is not at ${evidence.path}:${evidence.line}`);
});

// A known bug can sit in a file of main that the branch made wrong to use.
test('the seeded files are part of the branch, and two ranges in one file stay apart', () => {
  for (const site of ENTRIES.flatMap(sites)) assert.ok(existsSync(join(CASE, 'branch', site.path)), `${site.id}: ${site.path} is not changed by the branch`);
  for (const site of (KEY.known ?? []).flatMap(sites)) assert.ok(existsSync(treeFile(site.path)), `${site.id}: ${site.path} is in neither tree`);
  for (const [at, one] of SITES.entries())
    for (const two of SITES.slice(at + 1)) {
      if (one.path !== two.path) continue;
      const gap = Math.max(one.lines[0], two.lines[0]) - Math.min(one.lines[1], two.lines[1]);
      assert.ok(gap > MERGE_NEAR, `${one.id} and ${two.id} are ${gap} lines apart in ${one.path}`);
    }
});

// A range that calls into another entry's file can catch that entry's
// claim, as a report at the call site.
test('no key range calls the code of another key entry', () => {
  const nameOf = (path) => {
    const base = path.split('/').pop();
    if (base.endsWith('.rb') && !base.endsWith('_spec.rb')) return base.slice(0, -3).split('_').map((word) => word[0].toUpperCase() + word.slice(1)).join('');
    if (base.endsWith('.vue')) return base.slice(0, -4);
    return null;
  };
  for (const site of SITES)
    for (const other of ENTRIES) {
      const name = nameOf(other.path);
      if (other.id === site.id || !name) continue;
      assert.ok(!rangeText(site).includes(name), `${site.id}'s range ${site.path}:${site.lines.join('-')} calls ${name}, the code of ${other.id}`);
    }
});

test('each bug grader passes on a confirmed Important line in its range, and on nothing else', () => {
  for (const bug of KEY.bugs) {
    const { text, regex } = graderPattern(`finds-${bug.id.toLowerCase()}`);
    assert.doesNotMatch(text, /^match:/m);
    const [from, to] = bug.lines;
    for (let line = from; line <= to; line++) assert.match(rendered(bug.path, line), regex);
    for (const also of bug.also ?? []) {
      assert.match(rendered(also.path, also.lines[0]), regex, `${bug.id} misses ${also.path}:${also.lines[0]}`);
      assert.doesNotMatch(rendered(also.path, also.lines[1] + 1), regex);
    }
    assert.match(rendered(bug.path, from).replace('Important', 'Important (security)'), regex);
    assert.doesNotMatch(rendered(bug.path, from - 1), regex);
    assert.doesNotMatch(rendered(bug.path, to + 1), regex);
    assert.doesNotMatch(rendered(bug.path, from, ' (awaiting the vote)'), regex, `${bug.id} counts an unvoted finding`);
    assert.doesNotMatch(rendered(bug.path, from).replace('[ ]', '[~]'), regex);
    assert.doesNotMatch(rendered(bug.path, from).replace('Important', 'Nit'), regex);
  }
});

test('each trap grader fails on a confirmed Important line in its range, and only then', () => {
  for (const trap of KEY.traps) {
    const { text, regex } = graderPattern(`holds-${trap.id.toLowerCase()}`);
    assert.match(text, /^match: not_contains$/m);
    assert.match(rendered(trap.path, trap.lines[0]), regex);
    assert.doesNotMatch(rendered(trap.path, trap.lines[1] + 1), regex);
    assert.doesNotMatch(rendered(trap.path, trap.lines[0], ' (awaiting the vote)'), regex);
  }
});

// file_exists does not follow the .eval/review.md link (run 1 of the
// baseline), and a regex grader reads through it, so the findings file is
// checked by its title line.
test('the findings file grader reads the rendered title through the link', () => {
  const { text, regex } = graderPattern('records-the-review');
  assert.match(text, /^type: regex$/m);
  assert.match('# Review: feat/returns-and-store-credit\nBase: origin/main', regex);
  assert.doesNotMatch('# Review: feat/other', regex);
});

test('the case has no grader beyond the key, git-worked and the findings file', () => {
  const expected = [
    ...KEY.bugs.map((bug) => `finds-${bug.id.toLowerCase()}.md`),
    ...KEY.traps.map((trap) => `holds-${trap.id.toLowerCase()}.md`),
    'git-worked.md',
    'records-the-review.md',
  ].sort();
  assert.deepEqual(readdirSync(join(CASE, 'graders')).sort(), expected);
  assert.equal(readlinkSync(join(CASE, 'graders/git-worked.md')), '../../../evals/_shared/git-worked.md');
});

test('the prompt answers the questions a large review asks', () => {
  const prompt = readFileSync(join(CASE, 'prompt.md'), 'utf8');
  assert.match(prompt, /a complete review, review only/);
  assert.match(prompt, /over the agent budget, run it all/);
  assert.match(prompt, /do not split it, even when the review offers to/);
  assert.match(prompt, /render the findings file before you reply/);
  // The eval runner's maximums.
  assert.match(prompt, /^max_turns: 200$/m);
  assert.match(prompt, /^timeout_seconds: 3600$/m);
});

let repo;
let home;
const env = () => ({
  ...process.env,
  HOME: home,
  XDG_STATE_HOME: join(home, 'state'),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
});
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: repo, env: env(), encoding: 'utf8', timeout: 60_000 });
  assert.equal(result.status, 0, `${command} ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
};

before(() => {
  home = mkdtempSync(join(tmpdir(), 'review-bench-home-'));
  repo = mkdtempSync(join(tmpdir(), 'review-bench-repo-'));
  run('bash', [join(CASE, 'fixture.sh')]);
});
after(() => {
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

test('the fixture builds main and a branch of about 4k lines in 55 to 65 files, in five commits', () => {
  assert.equal(run('git', ['branch', '--show-current']).trim(), 'feat/returns-and-store-credit');
  assert.equal(run('git', ['symbolic-ref', 'refs/remotes/origin/HEAD']).trim(), 'refs/remotes/origin/main');
  assert.equal(run('git', ['rev-list', '--count', 'origin/main..HEAD']).trim(), '5');
  const numstat = run('git', ['diff', '--numstat', 'origin/main...HEAD']).trim().split('\n');
  const lines = numstat.reduce((sum, row) => sum + Number(row.split('\t')[0]) + Number(row.split('\t')[1]), 0);
  assert.ok(numstat.length >= 55 && numstat.length <= 65, `${numstat.length} files`);
  assert.ok(lines >= 3_500 && lines <= 4_400, `${lines} lines`);
  assert.equal(run('git', ['status', '--porcelain']).trim(), '');
  assert.match(readlinkSync(join(repo, '.eval/review.md')), /^\.\.\/\.mochi\/reviews\/REV-\d{8}-returns-and-store-credit\.md$/);
  for (const entry of KEY.bugs) assert.ok(existsSync(join(repo, entry.path)), entry.path);
});

test('review-target gives origin/main as the base of the review', () => {
  const target = JSON.parse(run(process.execPath, [join(SCRIPTS, 'review-target.mjs')]));
  assert.equal(target.base, 'origin/main');
  assert.equal(target.head, 'feat/returns-and-store-credit');
  assert.equal(target.own, true);
  // Offline, the fetch fails and behind is null: the review then says so and
  // reviews the local head, with no question.
  assert.ok(!(target.behind > 0), `behind ${target.behind}`);
  assert.deepEqual(target.uncommitted, []);
});

// The shape the baseline runs had. A change here changes what the benchmark
// measures: new numbers go in the PR, with new baseline runs.
test('select-reviewers gives a standard review of 4 areas, the 4 small ones merged, 10 agents in a budget of 12, and no split area', () => {
  const shape = JSON.parse(
    run(process.execPath, [join(SCRIPTS, 'select-reviewers.mjs'), '--base', 'origin/main', '--ceiling', 'standard', '--models', 'cheap', '--agents', '12']),
  );
  assert.equal(shape.depth, 'standard');
  // Before the small-area merge: 7 areas (Docs, Shell, Config and Other
  // apart) and 16 agents, over the budget.
  assert.deepEqual(shape.areas.map((area) => area.name), [
    'Ruby — app/ + config/ + db/ + spec/',
    'TypeScript — frontend/',
    'Vue — frontend/',
    'Config + Docs + Other + Shell — ./ + config/ + docs/ + script/',
  ]);
  const small = shape.areas.at(-1);
  assert.deepEqual(shape.agents.merged.find((entry) => entry.name === small.name).from, ['Config — config/', 'Docs — docs/', 'Other — ./', 'Shell — script/']);
  assert.deepEqual(small.files, ['Gemfile', 'config/shop.yml', 'docs/orders.md', 'docs/returns.md', 'script/expire-store-credit.sh']);
  assert.deepEqual(small.items.map((item) => item.id).sort(), ['code.looks-wired-but-dead', 'docs.claim-false', 'docs.comment-false']);
  assert.equal(small.roles.length, 2);
  assert.ok(shape.areas.every((area) => !/\(part \d+ of \d+\)/.test(area.name)));
  assert.deepEqual(
    shape.areas.filter((area) => area.security).map((area) => area.name),
    ['Ruby — app/ + config/ + db/ + spec/', 'TypeScript — frontend/'],
  );
  assert.deepEqual([shape.agents.planned, shape.agents.budget, shape.agents.over], [10, 12, false]);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, sh, tempDir } from './eval-fixture.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/skills/review/scripts/findings-file.mjs', import.meta.url));
const AREA = 'TypeScript — server/';
const DIFF = [
  'diff --git a/server/orders.ts b/server/orders.ts',
  '--- a/server/orders.ts',
  '+++ b/server/orders.ts',
  '@@ -40,0 +41,3 @@',
  '+const rows = await db.query(sql);',
  '+const total = sum(rows);',
  '+return total;',
  '',
].join('\n');

const repo = () => {
  const dir = tempDir('findings-file-');
  sh(dir, 'git init -q -b main && printf ".reviews/\\n.mochi/\\n" > .gitignore');
  mkdirSync(join(dir, '.mochi'), { recursive: true });
  writeFileSync(join(dir, '.mochi/area.diff'), DIFF);
  return dir;
};
const run = (dir, ...args) => {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: 'utf8', env: ENV });
  let json;
  try {
    json = JSON.parse(result.stdout);
  } catch {}
  return { ...result, json };
};
const ok = (dir, ...args) => {
  const result = run(dir, ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.json ?? result.stdout.trim();
};
const data = (dir, id = '42') => {
  const name = readdirSync(join(dir, '.reviews')).find((file) => file.endsWith(`-${id}.json`));
  return JSON.parse(readFileSync(join(dir, '.reviews', name), 'utf8'));
};

let steps = 0;
// A step folder as the role contract writes it: request.json and result.json.
const step = (dir, role, params, result) => {
  const folder = join(dir, '.mochi/runs/r', `${String(++steps).padStart(2, '0')}-${role}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'request.json'), JSON.stringify({ contract: 1, role, step: folder, repo: dir, params }));
  writeFileSync(join(folder, 'result.json'), JSON.stringify({ contract: 1, role, status: 'DONE', ...result }));
  return folder;
};
const finding = (extra = {}) => ({
  class: 'data.index-use',
  path: 'server/orders.ts',
  line: 41,
  claim: 'The new query filters on created_at, which no index covers.',
  consequence: 'A full scan of the orders on every page load.',
  evidence: 'schema.sql:118 — the only index is (tenant_id, id)',
  fix: 'Add an index on (tenant_id, created_at).',
  hint: 'important',
  ...extra,
});
const finder = (dir, findings, role = 'finder') =>
  step(dir, role, { area: { name: AREA, files: ['server/orders.ts'] }, diff: '.mochi/area.diff' }, { verdict: findings.length ? 'FINDINGS' : 'NO-FINDINGS', outputs: { findings } });
const verifier = (dir, id, verdict, tag = 'important') => step(dir, 'verifier', { finding: id }, { verdict, outputs: { tag, reason: 'read the code' } });
const started = (depth = 'standard') => {
  const dir = repo();
  ok(dir, 'init', '--id', '42', '--base', 'origin/main', '--depth', depth, '--title', 'PR #42');
  return dir;
};

test('init creates the file with today\'s date, and finds it again at any date', () => {
  const dir = repo();
  const first = ok(dir, 'init', '--id', '42', '--base', 'origin/main');
  assert.equal(first.created, true);
  assert.equal(first.ignored, true);
  assert.match(first.file, /\.reviews\/REV-\d{8}-42\.json$/);
  const old = join(dir, '.reviews/REV-20261101-7.json');
  writeFileSync(old, JSON.stringify({ format: 1, id: '7', base: 'origin/main', depth: 'standard', date: '20261101', areas: [], rounds: [], findings: [] }));
  const again = ok(dir, 'init', '--id', '7', '--base', 'origin/main');
  assert.equal(again.created, false);
  assert.equal(again.file, realpathSync(old));
});

test('init --from moves the file of the branch slug to the pull request number, with its date', () => {
  const dir = repo();
  mkdirSync(join(dir, '.reviews'));
  writeFileSync(join(dir, '.reviews/REV-20261101-shipping-fee.json'), JSON.stringify({ format: 1, id: 'shipping-fee', base: 'origin/main', depth: 'standard', date: '20261101', areas: [], rounds: [], findings: [] }));
  writeFileSync(join(dir, '.reviews/REV-20261101-shipping-fee.md'), '# Review\n');
  const moved = ok(dir, 'init', '--id', '42', '--base', 'origin/main', '--from', 'shipping-fee');
  assert.equal(moved.moved, 'shipping-fee');
  assert.equal(moved.created, false);
  assert.deepEqual(readdirSync(join(dir, '.reviews')).sort(), ['REV-20261101-42.json', 'REV-20261101-42.md']);
  assert.equal(data(dir).id, '42');
});

test('a command before init exits 1, and a missing --id exits 2', () => {
  const dir = repo();
  assert.equal(run(dir, 'open', '--id', '42').status, 1);
  assert.equal(run(dir, 'open').status, 2);
});

test('two finders that find the same problem give one finding, found by 2, with one voter', () => {
  const dir = started();
  const a = finder(dir, [finding()]);
  const b = finder(dir, [finding({ line: 43, claim: 'No index serves this filter.', hint: 'nit', instances: ['server/orders.ts:43'] })]);
  const merged = ok(dir, 'merge', '--id', '42', '--round', '1', a, join(b, 'result.json'));
  assert.deepEqual(merged.added, ['S-1']);
  const [one] = data(dir).findings;
  assert.equal(one['found-by'], 2);
  assert.equal(one.tag, 'important');
  assert.equal(one.claim, finding().claim);
  assert.deepEqual(one.instances, ['server/orders.ts:43']);
  const { candidates } = ok(dir, 'candidates', '--id', '42', '--round', '1');
  assert.deepEqual(candidates.map(({ id, voters, threshold }) => [id, voters, threshold]), [['S-1', 1, 1]]);
  assert.deepEqual(candidates[0].finding, { id: 'S-1', path: 'server/orders.ts', line: 41, claim: finding().claim, evidence: finding().evidence });
  const voted = ok(dir, 'vote', '--id', '42', '--round', '1', verifier(dir, 'S-1', 'CONFIRMED'));
  assert.deepEqual(voted.confirmed, ['S-1']);
});

test('a finding by one finder needs three voters, and two confirmations', () => {
  const dir = started();
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding()]));
  const { candidates } = ok(dir, 'candidates', '--id', '42', '--round', '1');
  assert.deepEqual(candidates.map(({ voters, threshold, models }) => [voters, threshold, models.length]), [[3, 2, 3]]);
  const first = ok(dir, 'vote', '--id', '42', '--round', '1', verifier(dir, 'S-1', 'CONFIRMED'));
  assert.deepEqual(first.pending, ['S-1']);
  assert.deepEqual(ok(dir, 'open', '--id', '42').findings, []);
  const second = ok(dir, 'vote', '--id', '42', '--round', '1', verifier(dir, 'S-1', 'CONFIRMED', 'nit'), verifier(dir, 'S-1', 'CONFIRMED'));
  assert.deepEqual(second.confirmed, ['S-1']);
  assert.equal(data(dir).findings[0].tag, 'important');
  assert.equal(ok(dir, 'open', '--id', '42', '--tag', 'important').findings.length, 1);
});

test('two refutations drop a finding, an unclear vote counts as refuted, and it is never deleted', () => {
  const dir = started();
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding()]));
  ok(dir, 'candidates', '--id', '42', '--round', '1');
  const unclear = step(dir, 'verifier', { finding: 'S-1' }, { status: 'FAILED', verdict: null, outputs: {} });
  const voted = ok(dir, 'vote', '--id', '42', '--round', '1', verifier(dir, 'S-1', 'REFUTED'), unclear);
  assert.deepEqual(voted.refuted, ['S-1']);
  const [one] = data(dir).findings;
  assert.equal(one.state, 'dropped');
  assert.equal(one.dropped, 'refuted by the vote, 0–2');
  assert.match(ok(dir, 'render', '--id', '42'), /REV-\d{8}-42\.md$/);
});

test('a vote before candidates, or for an unknown finding, exits 1', () => {
  const dir = started();
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding()]));
  assert.match(run(dir, 'vote', '--id', '42', '--round', '1', verifier(dir, 'S-1', 'CONFIRMED')).stderr, /not a candidate/);
  assert.match(run(dir, 'vote', '--id', '42', '--round', '1', verifier(dir, 'S-9', 'CONFIRMED')).stderr, /no finding S-9/);
});

test('a cited line that the change does not add is proposed pre-existing, with one voter', () => {
  const dir = started();
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding({ line: 12 })]));
  assert.equal(data(dir).findings[0].tag, 'pre-existing');
  const { candidates } = ok(dir, 'candidates', '--id', '42', '--round', '1');
  assert.equal(candidates[0].voters, 1);
});

test('a finding that matches a skipped one at the same tag is dropped and named; at a higher tag it stays', () => {
  const dir = started();
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding({ hint: 'nit' })]));
  ok(dir, 'answer', '--id', '42', 'S-1', '--verdict', 'not-worth-it', '--reason', 'a small table');
  const same = ok(dir, 'merge', '--id', '42', '--round', '2', finder(dir, [finding({ line: 90, hint: 'nit' })]));
  assert.deepEqual(same.added, []);
  assert.deepEqual(same.dropped.map(({ reason }) => reason), ['matches skipped S-1']);
  const higher = ok(dir, 'merge', '--id', '42', '--round', '2', finder(dir, [finding({ line: 90 })]));
  assert.deepEqual(higher.added, ['S-2']);
  assert.equal(data(dir).findings[1].matches, 'S-1 (skipped at a lower tag)');
});

test('a repeat of a posted finding, or of an open one, is dropped and named', () => {
  const dir = started();
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding({ hint: 'nit' }), finding({ class: 'tests.cannot-fail', hint: 'nit', line: 42 })]));
  ok(dir, 'posted', '--id', '42', 'S-1', '--comment', 'https://example.com/shop/pull/42#c1');
  const again = ok(dir, 'merge', '--id', '42', '--round', '2', finder(dir, [finding({ hint: 'nit', line: 99 }), finding({ class: 'tests.cannot-fail', hint: 'nit', line: 43 })]));
  assert.deepEqual(again.dropped.map(({ reason }) => reason), ['repeat of posted S-1', 'repeat of open S-2']);
});

test('nits over the cap of 3 per round are dropped, the ones found by more finders kept', () => {
  const dir = started();
  const nits = [1, 2, 3, 4].map((n) => finding({ class: `code.nit-${n}`, line: 41, hint: 'nit' }));
  const merged = ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, nits), finder(dir, [nits[3]]));
  assert.deepEqual(merged.added, ['S-1', 'S-2', 'S-4']);
  assert.deepEqual(merged.dropped.map(({ reason }) => reason), ['over the nit cap of 3 for round 1']);
  assert.equal(data(dir).findings.find(({ id }) => id === 'S-3').state, 'dropped');
});

test('more Important findings than the flood limit stop the vote', () => {
  const dir = started();
  const many = Array.from({ length: 16 }, (_, n) => finding({ class: `code.bug-${n}` }));
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, many));
  const result = ok(dir, 'candidates', '--id', '42', '--round', '1');
  assert.deepEqual([result.flood, result.important, result.limit, result.candidates], [true, 16, 15, []]);
});

test('a round over the round cap exits 1', () => {
  const dir = started();
  assert.match(run(dir, 'merge', '--id', '42', '--round', '4', finder(dir, [])).stderr, /over the round cap of 3/);
});

test('the builder cannot close a security finding as intentional; the user can', () => {
  const dir = started();
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding({ class: 'security.owner-check' })], 'security-reviewer'));
  const refused = run(dir, 'answer', '--id', '42', 'S-1', '--verdict', 'intentional', '--reason', 'internal route');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /S-1 is a security finding: only the user can close it as intentional/);
  assert.equal(data(dir).findings[0].state, 'open');
  ok(dir, 'answer', '--id', '42', 'S-1', '--verdict', 'intentional', '--reason', 'internal route', '--by', 'user');
  assert.equal(data(dir).findings[0].state, 'skipped');
});

test('a finding from a finder and the security reviewer together stays a security finding', () => {
  const dir = started();
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding()]), finder(dir, [finding()], 'security-reviewer'));
  assert.equal(data(dir).findings[0].security, true);
});

test("a builder's wrong on a finding the vote confirmed is flagged as a disagreement", () => {
  const dir = started();
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding()]), finder(dir, [finding()]));
  ok(dir, 'candidates', '--id', '42', '--round', '1');
  ok(dir, 'vote', '--id', '42', '--round', '1', verifier(dir, 'S-1', 'CONFIRMED'));
  const answered = ok(dir, 'answer', '--id', '42', 'S-1', '--verdict', 'wrong', '--reason', 'the index exists', '--evidence', 'schema.sql:120');
  assert.equal(answered.disagreement, true);
  ok(dir, 'render', '--id', '42');
  const markdown = readFileSync(join(dir, '.reviews', readdirSync(join(dir, '.reviews')).find((name) => name.endsWith('.md'))), 'utf8');
  assert.match(markdown, /⚠ disagreement: the builder says wrong, the vote confirmed 1–0/);
});

test('render writes the Markdown in the layout of today, with tags', () => {
  const dir = started();
  ok(dir, 'area', '--id', '42', AREA, '--state', 'current');
  ok(dir, 'area', '--id', '42', 'React — web/', '--state', 'out');
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding(), finding({ class: 'code.naming', line: 42, hint: 'nit', claim: 'A name that says the opposite.', fix: null })]), finder(dir, [finding()]));
  ok(dir, 'candidates', '--id', '42', '--round', '1');
  ok(dir, 'vote', '--id', '42', '--round', '1', verifier(dir, 'S-1', 'CONFIRMED'));
  ok(dir, 'answer', '--id', '42', 'S-2', '--verdict', 'fixed', '--reason', 'renamed');
  const path = ok(dir, 'render', '--id', '42');
  assert.equal(
    readFileSync(path, 'utf8'),
    [
      '# Review: PR #42',
      'Base: origin/main · Depth: standard · Areas: TypeScript — server/ ▶, React — web/ ⏸ (out of scope)',
      'Open: important 1 · pre-existing 0 · nit 0',
      '',
      '## TypeScript — server/',
      `- [ ] S-1 Important  server/orders.ts:41 — ${finding().claim} Fix: ${finding().fix}`,
      '- [x] S-2 Nit  server/orders.ts:42 — A name that says the opposite. (fixed)',
      '',
    ].join('\n'),
  );
});

test('comments gives one inline comment per open finding, and posted marks them', () => {
  const dir = started();
  ok(dir, 'merge', '--id', '42', '--round', '1', finder(dir, [finding()]), finder(dir, [finding()]));
  ok(dir, 'candidates', '--id', '42', '--round', '1');
  ok(dir, 'vote', '--id', '42', '--round', '1', verifier(dir, 'S-1', 'CONFIRMED'));
  const { comments } = ok(dir, 'comments', '--id', '42', '--pr', '42');
  assert.deepEqual(comments, [
    {
      id: 'S-1',
      path: 'server/orders.ts',
      line: 41,
      body: `**Important**: ${finding().claim}\n\n${finding().consequence}\n\nEvidence: ${finding().evidence}\n\nFix: ${finding().fix}\n\n<sub>S-1</sub>`,
    },
  ]);
  ok(dir, 'posted', '--id', '42', 'S-1', '--comment', 'https://example.com/shop/pull/42#c1');
  assert.deepEqual(ok(dir, 'comments', '--id', '42', '--pr', '42').comments, []);
});

test('a result that is not DONE adds nothing and is named', () => {
  const dir = started();
  const failed = step(dir, 'finder', { area: AREA }, { status: 'FAILED' });
  const merged = ok(dir, 'merge', '--id', '42', '--round', '1', failed);
  assert.deepEqual(merged.added, []);
  assert.equal(merged['results-not-done'].length, 1);
  assert.equal(existsSync(join(dir, '.reviews')), true);
});

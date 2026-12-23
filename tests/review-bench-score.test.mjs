import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { COLUMNS } from '../scripts/review-bench-score.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/review-bench-score.mjs', import.meta.url));

// A key of two bugs and one trap in a made-up repository.
const KEY = {
  'review-id': 'gift-cards',
  bugs: [
    { id: 'B1', path: 'app/cards.rb', lines: [10, 14], also: [{ path: 'docs/cards.md', lines: [3, 4] }] },
    { id: 'B2', path: 'web/Card.vue', lines: [30, 32] },
  ],
  traps: [{ id: 'T1', path: 'app/admin.rb', lines: [5, 7] }],
  known: [{ id: 'K1', path: 'app/mailer.rb', lines: [20, 22] }],
};

const finding = (id, path, line, fields = {}) => ({
  id, path, line, tag: 'important', state: 'open', instances: [`${path}:${line}`],
  votes: { decided: 'confirmed', confirmed: 2, refuted: 0 }, ...fields,
});
const awaiting = { votes: null };
const refuted = { state: 'dropped', dropped: 'refuted by the vote, 0–3: the guard is upstream', votes: { decided: 'refuted' } };

const task = (role, spec, area = 'Ruby — app/') => ({
  type: 'system', subtype: 'task_started', task_type: 'local_agent', subagent_type: `mochi:${role}`, description: `${role} (${spec}) — ${area}`,
});
const result = (fields = {}) => ({ type: 'result', subtype: 'success', terminal_reason: 'completed', total_cost_usd: 4.5, duration_ms: 60_000, ...fields });
const toolResult = (text) => ({ type: 'user', message: { content: [{ type: 'tool_result', content: text }] } });

// A kept folder as `claude plugin eval --keep-temp` leaves it.
const keptRun = ({ findings, trace, keyFile = KEY }) => {
  const kept = mkdtempSync(join(tmpdir(), 'bench-score-'));
  mkdirSync(join(kept, 'out'));
  writeFileSync(join(kept, 'out/trace.jsonl'), [{ type: 'system', subtype: 'init', model: 'claude-opus-5-5' }, ...trace].map((entry) => JSON.stringify(entry)).join('\n'));
  const reviews = join(kept, 'sealed/home/cwd/.mochi/reviews');
  mkdirSync(reviews, { recursive: true });
  if (findings) writeFileSync(join(reviews, 'REV-20261221-gift-cards.json'), JSON.stringify({ format: 1, findings }));
  writeFileSync(join(kept, 'key.json'), JSON.stringify(keyFile));
  return kept;
};

const score = (kept, ...args) => {
  const run = spawnSync(process.execPath, [SCRIPT, kept, '--key', join(kept, 'key.json'), '--label', 'run-1', ...args], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const lines = run.stdout.trim().split('\n');
  return Object.fromEntries(COLUMNS.map((column, at) => [column, lines.at(-1).split('\t')[at]]));
};

test('a run that voted: confirmed bugs, a refuted trap, a false positive with its place', () => {
  const kept = keptRun({
    findings: [
      finding('A-1', 'app/cards.rb', 12),
      finding('A-2', 'web/Card.vue', 31),
      finding('A-3', 'app/admin.rb', 6, refuted),
      finding('A-4', 'app/mailer.rb', 3),
      finding('A-5', 'app/mailer.rb', 9, { tag: 'nit', votes: null }),
    ],
    trace: [task('finder', 'sonnet/high'), task('finder', 'sonnet/medium'), task('verifier', 'sonnet/medium'), result()],
  });

  const row = score(kept);

  assert.equal(row.raised, '2/2');
  assert.equal(row.confirmed, '2/2');
  assert.equal(row.confirmed_ids, 'B1,B2');
  assert.equal(row.traps_held, '1/1');
  assert.equal(row.trap_states, 'T1=refuted');
  assert.equal(row.fp_confirmed, '1');
  assert.equal(row.fp_locations, 'app/mailer.rb:3');
  assert.equal(row.fp_awaiting, '0');
  assert.equal(row.flood, 'no');
  assert.equal(row.model, 'claude-opus-5-5');
  assert.equal(row.ended, 'success/completed; awaiting=0');
});

test('an unfinished widened vote scores as awaiting: the bug is not confirmed and the trap is not held', () => {
  const widened = { tag: 'pre-existing', votes: { needed: 3, threshold: 2, confirmed: 1, refuted: 0, decided: null, widened: true } };
  const kept = keptRun({
    findings: [finding('A-1', 'app/cards.rb', 11, widened), finding('A-2', 'app/admin.rb', 6, widened), finding('A-3', 'web/Card.vue', 30)],
    trace: [result()],
  });

  const row = score(kept);

  assert.equal(row.bug_states, 'B1=awaiting,B2=confirmed');
  assert.equal(row.confirmed, '1/2');
  assert.equal(row.trap_states, 'T1=awaiting');
  assert.equal(row.traps_held, '0/1');
  assert.equal(row.ended, 'success/completed; awaiting=2');
});

test('a flood stop: bugs are raised and awaiting, none confirmed, and the flood is named', () => {
  const kept = keptRun({
    findings: [finding('A-1', 'app/cards.rb', 10, awaiting), finding('A-2', 'app/admin.rb', 5, awaiting), finding('A-3', 'app/other.rb', 1, awaiting)],
    trace: [toolResult('{"round": 1, "flood": true, "important": 18, "limit": 15, "candidates": []}'), result()],
  });

  const row = score(kept);

  assert.equal(row.raised, '1/2');
  assert.equal(row.raised_ids, 'B1');
  assert.equal(row.confirmed, '0/2');
  assert.equal(row.bug_states, 'B1=awaiting,B2=missed');
  assert.equal(row.traps_held, '0/1');
  assert.equal(row.trap_states, 'T1=awaiting');
  assert.equal(row.fp_confirmed, '0');
  assert.equal(row.fp_awaiting, '1');
  assert.equal(row.flood, 'yes (18 important)');
  assert.equal(row.ended, 'success/completed; awaiting=3');
});

test('a trap fails on a confirmed Important finding, which is not also a false positive', () => {
  const kept = keptRun({ findings: [finding('A-1', 'app/admin.rb', 7)], trace: [result()] });

  const row = score(kept);

  assert.equal(row.traps_held, '0/1');
  assert.equal(row.trap_states, 'T1=confirmed');
  assert.equal(row.fp_confirmed, '0');
});

test('the best state wins, and a dropped repeat or a nit still counts as raised', () => {
  const kept = keptRun({
    findings: [
      finding('A-1', 'app/cards.rb', 11, refuted),
      finding('A-2', 'app/cards.rb', 13),
      finding('A-3', 'web/Card.vue', 30, { state: 'dropped', dropped: 'merged into a finding dropped as: repeat' }),
    ],
    trace: [result()],
  });

  const row = score(kept);

  assert.equal(row.bug_states, 'B1=confirmed,B2=dropped');
  assert.equal(row.raised, '2/2');
  assert.equal(row.confirmed, '1/2');
});

test('a hit only through instances, or just outside the range, is a near miss', () => {
  const kept = keptRun({
    findings: [
      finding('A-1', 'app/cards.rb', 40, { instances: ['app/cards.rb:40', 'app/cards.rb:12'] }),
      finding('A-2', 'web/Card.vue', 34),
    ],
    trace: [result()],
  });

  const row = score(kept);

  assert.equal(row.raised, '0/2');
  assert.equal(row.near_misses, 'B1@app/cards.rb:40,B2@web/Card.vue:34');
  assert.equal(row.fp_confirmed, '0');
  assert.equal(row.fp_locations, '-');
});

test('agents by role and model, from the started tasks', () => {
  const kept = keptRun({
    findings: [],
    trace: [
      task('finder', 'sonnet/high'), task('finder', 'sonnet/high', 'Vue — web/'), task('finder', 'sonnet/medium'),
      task('security-reviewer', 'opus/high'), task('verifier', 'sonnet/medium'), task('verifier', 'opus/medium'),
      result({ subagent_stats: { spawned: 6 } }),
    ],
  });

  const row = score(kept);

  assert.equal(row.agents, '6');
  assert.equal(row.agents_by_role, 'finder=3 (sonnet/high 2, sonnet/medium 1); security-reviewer=1 (opus/high 1); verifier=2 (sonnet/medium 1, opus/medium 1)');
});

test('agents from the Agent calls when the trace has no started tasks, and a count that disagrees is named', () => {
  const call = (type, description) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Agent', input: { subagent_type: type, description } }] } });
  const kept = keptRun({
    findings: [],
    trace: [call('mochi:finder', 'finder (sonnet/high) — Docs — docs/'), result({ subagent_stats: { spawned: 2 } })],
  });

  const row = score(kept);

  assert.equal(row.agents, '1 (trace says 2)');
  assert.equal(row.agents_by_role, 'finder=1 (sonnet/high 1)');
});

test('cost and duration come from the result JSON when given, else from the trace', () => {
  const kept = keptRun({ findings: [], trace: [result({ total_cost_usd: 2 }), result({ total_cost_usd: 7.256, duration_ms: 30_000 })] });
  const aggregate = join(kept, 'aggregate.json');
  writeFileSync(aggregate, JSON.stringify({ cases: [{ arms: { with: [{ costUsd: 12.3456, durationSeconds: 2_400, error: null, tracePath: join(kept, 'out/trace.jsonl') }] } }] }));

  const fromTrace = score(kept);
  const fromResult = score(kept, '--result', aggregate);

  assert.deepEqual([fromTrace.cost_usd, fromTrace.duration_s], ['7.26', '90']);
  assert.deepEqual([fromResult.cost_usd, fromResult.duration_s], ['12.35', '2400']);
});

test('a run cut off at max_turns says so, and a run with no findings file too', () => {
  const kept = keptRun({ findings: null, trace: [result({ subtype: 'error_max_turns', terminal_reason: 'max_turns' })] });

  const row = score(kept);

  assert.equal(row.ended, 'error_max_turns/max_turns; no findings file; awaiting=0');
  assert.equal(row.raised, '0/2');
});

test('--header prints the column names first', () => {
  const kept = keptRun({ findings: [], trace: [result()] });
  const run = spawnSync(process.execPath, [SCRIPT, kept, '--key', join(kept, 'key.json'), '--header'], { encoding: 'utf8' });

  const [header, row] = run.stdout.trim().split('\n');
  assert.equal(header, COLUMNS.join('\t'));
  assert.equal(row.split('\t').length, COLUMNS.length);
});

test('a kept folder that is still sealed exits 1 with the chmod line', { skip: process.getuid?.() === 0 }, () => {
  const kept = realpathSync(keptRun({ findings: [], trace: [result()] }));
  chmodSync(join(kept, 'sealed'), 0o000);

  const run = spawnSync(process.execPath, [SCRIPT, kept, '--key', join(kept, 'key.json')], { encoding: 'utf8' });
  chmodSync(join(kept, 'sealed'), 0o700);

  assert.equal(run.status, 1);
  assert.match(run.stderr, new RegExp(`chmod 700 ${kept} ${kept}/sealed`));
  assert.equal(run.stdout, '');
});

test('a bug found at one of its other sites counts for it, and a known bug is neither recall nor a false positive', () => {
  const kept = keptRun({
    findings: [finding('A-1', 'docs/cards.md', 4), finding('A-2', 'app/mailer.rb', 21), finding('A-3', 'app/mailer.rb', 60)],
    trace: [result()],
  });

  const row = score(kept);

  assert.equal(row.confirmed_ids, 'B1');
  assert.equal(row.known_hits, 'K1@app/mailer.rb:21=confirmed');
  assert.equal(row.fp_confirmed, '1');
  assert.equal(row.fp_locations, 'app/mailer.rb:60');
});

test('a run with no result entry prints unknown cost and duration, not zero', () => {
  const kept = keptRun({ findings: [], trace: [task('finder', 'sonnet/high')] });

  const row = score(kept);

  assert.deepEqual([row.cost_usd, row.duration_s], ['unknown', 'unknown']);
  assert.equal(row.ended, 'no result; awaiting=0');
});

test('a kept folder with no trace exits 1 and prints no line', () => {
  const kept = keptRun({ findings: [], trace: [] });
  writeFileSync(join(kept, 'out/trace.jsonl'), '');

  const run = spawnSync(process.execPath, [SCRIPT, kept, '--key', join(kept, 'key.json')], { encoding: 'utf8' });

  assert.equal(run.status, 1);
  assert.match(run.stderr, /has no run data/);
  assert.equal(run.stdout, '');
});

test('the script runs through a symlinked folder, as /tmp and $TMPDIR are on macOS', () => {
  const kept = keptRun({ findings: [finding('A-1', 'app/cards.rb', 12)], trace: [result()] });
  const links = mkdtempSync(join(tmpdir(), 'bench-links-'));
  symlinkSync(dirname(SCRIPT), join(links, 'scripts'));
  symlinkSync(kept, join(links, 'kept'));
  const aggregate = join(kept, 'aggregate.json');
  writeFileSync(aggregate, JSON.stringify({ cases: [{ arms: { with: [{ costUsd: 3, durationSeconds: 60, tracePath: join(kept, 'out/trace.jsonl') }, { costUsd: 9, tracePath: '/elsewhere/out/trace.jsonl' }] } }] }));

  const run = spawnSync(process.execPath, [join(links, 'scripts/review-bench-score.mjs'), join(links, 'kept'), '--key', join(kept, 'key.json'), '--result', aggregate], { encoding: 'utf8' });

  assert.equal(run.status, 0, run.stderr);
  const row = Object.fromEntries(COLUMNS.map((column, at) => [column, run.stdout.trim().split('\t')[at]]));
  assert.equal(row.confirmed_ids, 'B1');
  assert.equal(row.cost_usd, '3.00');
});

test('save copies a kept run to a folder that stays, and the saved run scores the same', () => {
  const kept = realpathSync(keptRun({ findings: [finding('A-1', 'app/cards.rb', 12), finding('A-2', 'app/admin.rb', 6, refuted)], trace: [task('finder', 'sonnet/high'), result()] }));
  const aggregate = join(kept, 'aggregate.json');
  writeFileSync(aggregate, JSON.stringify({ costUsd: 12, cases: [{ arms: { with: [{ costUsd: 9, durationSeconds: 600, tracePath: '/private/tmp/e-other/out/trace.jsonl' }, { costUsd: 3, durationSeconds: 60, tracePath: join(kept, 'out/trace.jsonl') }] } }] }));
  const to = join(mkdtempSync(join(tmpdir(), 'bench-saved-')), 'opus-1');

  const saved = spawnSync(process.execPath, [SCRIPT, 'save', kept, '--to', to, '--result', aggregate, '--key', join(kept, 'key.json')], { encoding: 'utf8' });
  const fromKept = score(kept, '--result', aggregate);
  const fromSaved = score(to, '--key', join(kept, 'key.json'));

  assert.equal(saved.status, 0, saved.stderr);
  assert.match(saved.stdout, /saved trace\.jsonl, findings\.json, result\.json/);
  assert.deepEqual({ ...fromSaved, label: '' }, { ...fromKept, label: '' });
  assert.equal(fromSaved.cost_usd, '3.00');
  assert.equal(fromSaved.confirmed_ids, 'B1');
});

test('save never writes over a saved run', () => {
  const kept = realpathSync(keptRun({ findings: [], trace: [result()] }));
  const to = join(mkdtempSync(join(tmpdir(), 'bench-saved-')), 'opus-1');
  const save = () => spawnSync(process.execPath, [SCRIPT, 'save', kept, '--to', to, '--key', join(kept, 'key.json')], { encoding: 'utf8' });

  const first = save();
  const second = save();

  assert.equal(first.status, 0, first.stderr);
  assert.equal(second.status, 1);
  assert.match(second.stderr, /already holds a saved run/);
});

test('past_eof counts the kept Important findings whose line is past the end of the file', () => {
  const kept = keptRun({
    findings: [
      finding('A-1', 'app/cards.rb', 12),
      finding('A-2', 'app/cards.rb', 61),
      finding('A-3', 'web/Card.vue', 99, awaiting),
      finding('A-4', 'app/cards.rb', 70, refuted),
      finding('A-5', 'app/cards.rb', 80, { tag: 'nit', votes: null }),
    ],
    trace: [result()],
  });
  // The case's tree sits next to the key: app/cards.rb on the branch, web/Card.vue on main.
  mkdirSync(join(kept, 'branch/app'), { recursive: true });
  writeFileSync(join(kept, 'branch/app/cards.rb'), `${'line\n'.repeat(60)}`);
  mkdirSync(join(kept, 'base/web'), { recursive: true });
  writeFileSync(join(kept, 'base/web/Card.vue'), `${'line\n'.repeat(40)}`);

  const row = score(kept);

  assert.equal(row.past_eof, '2');
  assert.equal(row.confirmed_ids, 'B1');
  assert.equal(row.fp_locations, 'app/cards.rb:61');
});

test('line_fixed counts the kept Important findings that the line guard touched', () => {
  const kept = keptRun({
    findings: [
      finding('A-1', 'app/cards.rb', 12, { 'line-from': 412 }),
      finding('A-2', 'app/other.rb', null, { 'line-note': 'cited :999, past the end of app/other.rb (40 lines)' }),
      finding('A-3', 'app/admin.rb', 6, { ...refuted, 'line-from': 88 }),
      finding('A-4', 'web/Card.vue', 31),
    ],
    trace: [result()],
  });

  const row = score(kept);

  assert.equal(row.line_fixed, '2');
  assert.equal(row.confirmed_ids, 'B1,B2');
  assert.equal(row.fp_locations, 'app/other.rb:?');
});

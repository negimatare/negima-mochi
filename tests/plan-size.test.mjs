// plan-size.mjs: the size facts of a plan, from which build and plan decide
// whether to suggest a split.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, tempDir } from './eval-fixture.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/scripts/plan-size.mjs', import.meta.url));

const run = (text) => {
  const path = join(tempDir('plan-size-'), 'plan.md');
  if (text !== undefined) writeFileSync(path, text);
  const result = spawnSync(process.execPath, [SCRIPT, path], { encoding: 'utf8', env: ENV });
  return { status: result.status, stderr: result.stderr, json: result.status === 0 ? JSON.parse(result.stdout) : null };
};

const plan = ({ header = '', slices, risks }) =>
  [
    '# Order exports',
    header,
    '## Problem',
    'Finance rebuilds the month by hand.',
    '',
    '## Slices',
    ...slices.map((slice, index) => `${index + 1}. ${slice}`),
    '',
    '## Risks and open questions',
    ...risks,
    '',
  ].join('\n');
const estimated = (count, lines) => Array.from({ length: count }, (_, index) => `Slice ${index + 1} (~${lines} lines) — tests: one.`);

test('counts the slices, sums their estimates, and reads a bold Ships line of together in any letter case, with a period', () => {
  const slices = ['The CSV rows (~120 lines) — tests: two orders.', 'The month filter, over two lines\n   (~80 lines) — tests: September only.', 'The download link — tests: one.'];
  const { json, stderr } = run(plan({ slices, risks: ['- **Ships:** Together.', '- Which mail service is open.'] }));
  assert.deepEqual(json, { kind: 'plan', slices: 3, lines: 200, ships: 'Together.', split: false, reasons: [], ask: null }, stderr);
});

test('more than six slices, or more than 650 lines, is a split', () => {
  assert.deepEqual(run(plan({ slices: estimated(7, 100), risks: ['- Ships: together'] })).json.reasons, ['slices', 'lines']);
  const { json } = run(plan({ slices: estimated(3, 230), risks: ['- Ships: together'] }));
  assert.equal(json.split, true);
  assert.deepEqual(json.reasons, ['lines']);
});

test('a plan of exactly 650 lines is no split, and one of 651 lines is', () => {
  const atLimit = run(plan({ slices: estimated(5, 130), risks: ['- Ships: together'] })).json;
  assert.equal(atLimit.lines, 650);
  assert.equal(atLimit.split, false);
  const over = run(plan({ slices: [...estimated(4, 130), 'Slice 5 (~131 lines) — tests: one.'], risks: ['- Ships: together'] })).json;
  assert.equal(over.lines, 651);
  assert.deepEqual(over.reasons, ['lines']);
});

test('a Ships line that is not together is a split, and gives its text', () => {
  const risks = ['- Ships: slices 1 and 2 now; slice 3 after every mobile client', '  has upgraded.'];
  const { json } = run(plan({ slices: estimated(3, 30), risks }));
  assert.equal(json.ships, 'slices 1 and 2 now; slice 3 after every mobile client has upgraded.');
  assert.equal(json.split, true);
  assert.deepEqual(json.reasons, ['ships']);
});

test('a Ships line of together with an exception names an order, so it is a split', () => {
  const { json } = run(plan({ slices: estimated(3, 30), risks: ['- Ships: together, except slice 3 waits for the app release.'] }));
  assert.deepEqual(json.reasons, ['ships']);
});

test('an old plan with no Ships line, at six slices, is no split, and asks the ships question', () => {
  const { json } = run(plan({ slices: estimated(6, 30), risks: ['- Slice 3 ships after every client has upgraded.'] }));
  assert.equal(json.ships, null);
  assert.equal(json.split, false);
  assert.equal(json.ask, 'ships');
});

test('a plan with no Ships line that is already a split asks nothing', () => {
  const { json } = run(plan({ slices: estimated(3, 230), risks: ['- Which mail service is open.'] }));
  assert.equal(json.split, true);
  assert.equal(json.ask, null);
});

test('a part of a split plan, at 650 lines, is a part, and its Ships line of together is no reason to split', () => {
  const header = '\nPart 2 of 3 of .mochi/plans/20261102-order-exports.md. Build after part 1 is merged and every mobile client has upgraded.\n';
  const { json } = run(plan({ header, slices: estimated(5, 130), risks: ['- Ships: together'] }));
  assert.equal(json.kind, 'part');
  assert.equal(json.lines, 650);
  assert.equal(json.split, false);
});

test('a split index gives only its kind and its parts', () => {
  const index = [
    '# Order exports — split into parts',
    '',
    'Build the parts in order, each on its own branch and pull request.',
    '',
    '1. .mochi/plans/20261102-order-exports-1-monthly-csv.md — finance downloads a month. Ready to build.',
    '2. .mochi/plans/20261102-order-exports-2-customer-statement.md — support exports a customer. Build after part 1 is merged.',
    '',
    'Dropped with the user\'s agreement: nothing.',
    '',
  ].join('\n');
  assert.deepEqual(run(index).json, {
    kind: 'index',
    parts: ['.mochi/plans/20261102-order-exports-1-monthly-csv.md', '.mochi/plans/20261102-order-exports-2-customer-statement.md'],
  });
});

test('an index written before the state folder moved still gives its parts, under .mochi/plans/', () => {
  const index = '# Order exports — split into parts\n\n1. .plans/20261102-order-exports-1-monthly-csv.md — finance downloads a month.\n2. .plans/20261102-order-exports-2-customer-statement.md — support exports a customer.\n';
  assert.deepEqual(run(index).json, {
    kind: 'index',
    parts: ['.mochi/plans/20261102-order-exports-1-monthly-csv.md', '.mochi/plans/20261102-order-exports-2-customer-statement.md'],
  });
});

test('a plan with no Slices section, or a missing file, exits 1 with the reason', () => {
  const noSlices = run('# Order exports\n\n## Problem\nFinance rebuilds the month by hand.\n');
  assert.equal(noSlices.status, 1);
  assert.match(noSlices.stderr, /^plan-size: \S+plan\.md: it has no ## Slices section\.$/m);
  const missing = run();
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /^plan-size: \S+plan\.md: no such file\.$/m);
});

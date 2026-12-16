import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lint } from '../plugins/mochi/skills/commit/scripts/message-lint.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/skills/commit/scripts/message-lint.mjs', import.meta.url));
const run = (message, ...args) => {
  const file = join(mkdtempSync(join(tmpdir(), 'message-lint-')), 'COMMIT_MSG');
  writeFileSync(file, message);
  return spawnSync(process.execPath, [SCRIPT, file, ...args], { encoding: 'utf8' });
};

const GOOD = `feat(checkout): add the shipping fee to the total

The total left out the shipping fee, so customers paid less than the
order cost. See https://example.com/a/very/long/link/that/does/not/wrap/at/seventy-two/characters

Refs: #12
🤖 Generated with [Claude Code](https://claude.com/claude-code)
Co-Authored-By: Shop Bot With A Long Name For The Trailer Line <noreply@example.com>
`;

test('a message by the rules passes, with its links and trailers past the wrap and the attribution line', () => {
  assert.deepEqual(lint(GOOD), []);
  const cli = run(GOOD);
  assert.equal(cli.status, 0);
  assert.equal(cli.stderr, '');
});

test('the headers that the rules allow pass', () => {
  for (const header of [
    'feat(feed): embed the seed list [SHOP-12]',
    'fix!: drop the old coupon field',
    'fix(cart)!: bring back the empty-cart message [skip-changelog]',
    'chore(release): prepare 1.5.1',
    'feat(stack): ship lint presets that setup-project adds (#23)',
    'docs: name `CLAUDE.md` in the setup steps',
    'perf(api): cache HTTP responses for the catalogue',
  ])
    assert.deepEqual(lint(header), [], header);
});

test('each format rule names its problem', () => {
  const cases = [
    ['add the cart total', /header: write it as/],
    ['feature(cart): add the total', /type: "feature"/],
    ['feat(cart, checkout): add the total', /scope: "cart, checkout"/],
    ['feat(cart): add the shipping fee to the total, and show it on the receipt page', /header: 78 characters; the limit is 72/],
    ['feat(cart): Add the total', /subject: start with a lowercase letter/],
    ['feat(cart): add the total.', /subject: remove the period/],
    ['feat(cart): added the total', /"added" is not the imperative/],
    ['feat(cart): adding the total', /"adding" is not the imperative/],
    ['feat(cart): made the total right', /"made" is not the imperative/],
    ['feat(cart): add the total\nThe body.', /body: leave one blank line/],
    [`feat(cart): add the total\n\n${'word '.repeat(16)}`, /body line 3: 80 characters/],
    ['feat(cart): add the total ✨', /header: remove the emoji/],
  ];
  for (const [message, problem] of cases) {
    const problems = lint(message);
    assert.equal(problems.length, 1, `${message}: ${problems}`);
    assert.match(problems[0], problem);
  }
});

test('each wording rule names its problem, outside code and trailers', () => {
  const cases = [
    ['fix: fix bug', /"fix bug" is too vague/],
    ['chore: misc', /"misc" is too vague/],
    ['fix: fixed bugs', /"fixed bugs" is too vague/],
    ['feat(cart): leverage the cache for the total', /"leverage" is filler/],
    ['feat(cart): add the total\n\nThis commit adds a robust total.', /"This commit" is filler/],
  ];
  for (const [message, problem] of cases) assert.ok(lint(message).some((line) => problem.test(line)), `${message}: ${lint(message)}`);
  assert.deepEqual(lint('feat(cart): rename `robustTotal` to `total`\n\nReviewed-by: Robust Team <team@example.com>'), []);
});

test('with the project guideline, only the wording rules apply', () => {
  assert.deepEqual(lint('Added the cart total. ✨', { guideline: true }), []);
  assert.match(lint('Leverage the cache', { guideline: true })[0], /"Leverage" is filler/);
  assert.equal(run('Added the cart total.', '--guideline').status, 0);
});

test('git comment lines, the diff below the scissors and the headers that git writes are not checked', () => {
  assert.deepEqual(lint('feat(cart): add the total\n# Please enter the commit message.\n# On branch feat/total'), []);
  assert.deepEqual(lint('feat(cart): add the total\n\n# ------------------------ >8 ------------------------\n+const robust = true; // ✨'), []);
  for (const header of ['Merge branch \'main\' into feat/total', 'Revert "feat(cart): add the total"', 'fixup! feat(cart): add the total'])
    assert.deepEqual(lint(header), [], header);
});

test('a bad message exits 1 with one line per problem, and wrong arguments exit 2', () => {
  const cli = run('Updated files.');
  assert.equal(cli.status, 1);
  assert.deepEqual(cli.stderr.trim().split('\n'), [
    'message-lint: header: write it as <type>(<scope>): <subject>, as Conventional Commits.',
    'message-lint: subject: start with a lowercase letter.',
    'message-lint: subject: remove the period at the end.',
    'message-lint: subject: "updated" is not the imperative; write the verb as an instruction ("add", not "added" or "adding").',
    'message-lint: subject: "Updated files." is too vague; say what changes and where.',
  ]);
  assert.equal(lint('').length, 1);
  assert.equal(spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' }).status, 2);
  assert.equal(spawnSync(process.execPath, [SCRIPT, '/no/such/file'], { encoding: 'utf8' }).status, 2);
});

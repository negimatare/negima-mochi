import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lint, lintBody, lintTitle } from '../plugins/mochi/scripts/message-lint.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/scripts/message-lint.mjs', import.meta.url));
const run = (message, ...args) => {
  const file = join(mkdtempSync(join(tmpdir(), 'message-lint-')), 'COMMIT_MSG');
  writeFileSync(file, message);
  return spawnSync(process.execPath, [SCRIPT, file, ...args], { encoding: 'utf8' });
};

const GOOD = `feat(checkout): add the shipping fee to the total

The total left out the shipping fee, so customers paid less than the
order cost. See https://example.com/a/very/long/link/that/does/not/wrap/at/seventy-two/characters
src/checkout/shipping/fee/rules/by-region/for-each-carrier/and-each-weight-band.ts

🤖 Generated with [Claude Code](https://claude.com/claude-code)

BREAKING CHANGE: \`total\` now takes the shipping fee as its second argument, for each caller
Refs: #12
Co-Authored-By: Shop Bot With A Long Name For The Trailer Line <noreply@example.com>
`;

test('a message by the rules passes: links, a long path and the trailers past the wrap, and the attribution line', () => {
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
    'test(cart): reseed the fixtures',
    'docs: name the Shop™ brand',
    'chore(release): prepare 1.5.1',
    'feat(stack): ship lint presets that setup-project adds (#23)',
    'docs: name `CLAUDE.md` in the setup steps',
    'perf(api): HTTP responses for the catalogue now come from the cache',
  ])
    assert.deepEqual(lint(header), [], header);
  assert.match(lint('Merge the duplicate fee rules')[0], /header: write it as/);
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
    ['fix: fix the bug [SHOP-12]', /"fix the bug" is too vague/],
    ['chore: misc', /"misc" is too vague/],
    ['fix: fixed bugs', /"fixed bugs" is too vague/],
    ['feat: leverage the cache for the total', /"leverage" is filler/],
    ['feat(cart): add the total\n\nBefore: a robust total.\n\nRefs: #12', /"robust" is filler/],
    ['feat(cart): add the total\n\nThis commit adds a robust total.', /"This commit" is filler/],
  ];
  for (const [message, problem] of cases) assert.ok(lint(message).some((line) => problem.test(line)), `${message}: ${lint(message)}`);
  assert.deepEqual(lint('feat(cart): rename `robust` to `strict`\n\nReviewed-by: Robust Team <team@example.com>'), []);
});

test('with the project guideline, only the wording rules apply', () => {
  assert.deepEqual(lint('Added the cart total. ✨', { guideline: true }), []);
  assert.match(lint('Leverage the cache', { guideline: true })[0], /"Leverage" is filler/);
  assert.match(lint('Fix bug', { guideline: true })[0], /too vague/);
  assert.equal(run('Added the cart total.', '--guideline').status, 0);
});

test('git comment lines, the diff below the scissors and the headers that git writes are not checked', () => {
  assert.deepEqual(lint('feat(cart): add the total\n# Please enter the commit message.\n# On branch feat/total'), []);
  assert.deepEqual(lint('feat(cart): add the total\n\n# ------------------------ >8 ------------------------\n+const robust = true; // ✨'), []);
  for (const header of ['Merge branch \'main\' into feat/total', 'Revert "feat(cart): add the total"', 'fixup! feat(cart): add the total'])
    assert.deepEqual(lint(header), [], header);
});

test('with the request, the message ends with its trailers and has no other attribution', () => {
  const trailers = ['Co-Authored-By: Shop Bot <bot@example.com>'];
  const base = 'feat(cart): add the total\n\nThe total left out the fee.\n\n';
  assert.deepEqual(lint(`${base}${trailers[0]}`, { trailers }), []);
  assert.deepEqual(lint(`${base}Co-Authored-By: Other Bot <other@example.com>`, { trailers }), [
    'trailer: add "Co-Authored-By: Shop Bot <bot@example.com>", as the request gives it.',
    'trailer: remove "Co-Authored-By: Other Bot <other@example.com>"; the request gives the only attribution.',
  ]);
  assert.deepEqual(lint(`${base}🤖 Generated with [a tool](https://example.com)\n\n${trailers[0]}`, { trailers }), [
    'trailer: remove "🤖 Generated with [a tool](https://example.com)"; the request gives the only attribution.',
  ]);
  assert.deepEqual(lint(`feat(api): add the client generated with the schema tool`, { trailers: [] }), []);
  const dir = mkdtempSync(join(tmpdir(), 'message-lint-request-'));
  writeFileSync(join(dir, 'request.json'), JSON.stringify({ params: { trailers } }));
  assert.equal(run(`${base}${trailers[0]}`, '--request', join(dir, 'request.json')).status, 0);
  assert.equal(run(base, '--request', join(dir, 'request.json')).status, 1);
  assert.equal(run(base, '--request').status, 2);
});

test('the script also runs from a path below a symbolic link', () => {
  const dir = mkdtempSync(join(tmpdir(), 'message-lint-link-'));
  symlinkSync(dirname(SCRIPT), join(dir, 'scripts'));
  const file = join(dir, 'COMMIT_MSG');
  writeFileSync(file, 'Updated files.');
  assert.equal(spawnSync(process.execPath, [join(dir, 'scripts/message-lint.mjs'), file], { encoding: 'utf8' }).status, 1);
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
  assert.deepEqual(lint(''), ['header: the message is empty.']);
  assert.equal(spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' }).status, 2);
  assert.equal(spawnSync(process.execPath, [SCRIPT, '/no/such/file'], { encoding: 'utf8' }).status, 2);
});

const FOOTER = '🍁 Generated with Negima Mochi powered by [Claude Code](https://claude.com/claude-code)';
const BODY = `## TL;DR

The cart counts its items with \`prices.length\`, so each cart shows the right count. See [the request](https://example.com/robust-cart/12).

## Why

A cache keyed by the prices gave one count for two carts with the same prices, and the length needs no cache. A memoised count lost: the list is short.

- The \`robust\` flag keeps its name.
- The old \`leverage()\` helper is gone.

\`\`\`sh
# run the cart tests
npm test # a robust cache, seamless ✨
\`\`\`

---

${FOOTER}
`;

test('a pull request title follows the header rules on one line, with the ticket of the request', () => {
  assert.deepEqual(lintTitle('feat(cart): count the items directly\n'), []);
  assert.deepEqual(lintTitle('feat(cart): count the items directly [SHOP-12]', { ticket: 'SHOP-12' }), []);
  assert.match(lintTitle('feat(cart): count the items directly', { ticket: 'SHOP-12' })[0], /add " \[SHOP-12\]"/);
  assert.match(lintTitle('Updated files.')[0], /^title: write it as/);
  assert.match(lintTitle('feat(cart): count the items\nsecond line').at(-1), /one line/);
  assert.deepEqual(lintTitle(''), ['title: the title is empty.']);
});

test('a pull request body by the rules passes: code, URLs, a fenced comment and the footer are not wording', () => {
  assert.deepEqual(lintBody(BODY), []);
  assert.deepEqual(lintBody(''), ['body: the body is empty.']);
});

test('each body rule names its problem', () => {
  const cases = [
    [BODY.replace('The cart counts', 'This PR counts'), /body line 3: "This PR" is filler/],
    [BODY.replace('- The \`robust\` flag keeps its name.', '- The \`robust\` flag\n  keeps its name.'), /it goes on with the paragraph/],
    [BODY.replace('the list is short.', 'the list is short. ✨'), /body line 7: remove the emoji/],
    [BODY.replace('so each cart', 'so each\ncart'), /body line 4: it goes on with the paragraph of line 3/],
    [BODY.replace('## Why', '## Reasons'), /add the "Why" section/],
    [BODY.replace('## Why', '## Why\n\nText.\n\n## Test plan'), /remove "Test plan"/],
    [BODY.replace(FOOTER, '🤖 Generated with [Claude Code](https://claude.com/claude-code)'), /remove "🤖 Generated with/],
    [`${BODY}\nCo-Authored-By: Shop Bot <bot@example.com>\n`, /footer: end the body with/],
    [BODY.replace('A cache keyed', '<One paragraph for each decision: the reason, and the alternative that lost. Each drift from the plan, with its reason.>\n\nA cache keyed'), /replace the template's placeholder/],
  ];
  for (const [body, problem] of cases) assert.ok(lintBody(body).some((line) => problem.test(line)), `${problem}: ${lintBody(body)}`);
});

test('the Screenshots section comes only with images', () => {
  const shots = BODY.replace('---', '## Screenshots\n\n| Before | After |\n|---|---|\n| ![Before](</tmp/leverage b/before.png>) | ![After](</tmp/a b/after.png>) |\n\n---');
  assert.deepEqual(lintBody(shots, { images: true }), []);
  assert.match(lintBody(shots).join('\n'), /remove "Screenshots"; the request gives no images/);
  assert.match(lintBody(BODY, { images: true }).join('\n'), /add the "Screenshots" section/);
});

test('with a repo template, the body has its sections and the kit footer', () => {
  const template = join(mkdtempSync(join(tmpdir(), 'message-lint-template-')), 'pull_request_template.md');
  writeFileSync(template, '## Summary\n\n## Testing\n');
  const body = `## Summary\n\nThe cart counts its items directly.\n\n## Testing\n\nThe cart tests cover the count.\n\n---\n\n${FOOTER}\n`;
  assert.deepEqual(lintBody(body, { template }), []);
});

test('the title and body modes on the command line, with the request', () => {
  const dir = mkdtempSync(join(tmpdir(), 'message-lint-pr-'));
  writeFileSync(join(dir, 'title.txt'), 'feat(cart): count the items directly\n');
  writeFileSync(join(dir, 'body.md'), BODY);
  writeFileSync(join(dir, 'request.json'), JSON.stringify({ params: { ticket: 'SHOP-12' } }));
  const node = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  assert.equal(node('--title', join(dir, 'title.txt')).status, 0);
  assert.equal(node('--title', join(dir, 'title.txt'), '--request', join(dir, 'request.json')).status, 1);
  assert.equal(node('--body', join(dir, 'body.md'), '--request', join(dir, 'request.json')).status, 0);
  writeFileSync(join(dir, 'shots.md'), BODY.replace('---', '## Screenshots\n\n| Before | After |\n|---|---|\n| ![Before](</tmp/before.png>) | ![After](</tmp/after.png>) |\n\n---'));
  writeFileSync(join(dir, 'images.json'), JSON.stringify({ params: { images: { before: '/tmp/before.png', after: '/tmp/after.png' } } }));
  assert.equal(node('--body', join(dir, 'shots.md'), '--request', join(dir, 'images.json')).status, 0);
  assert.equal(node('--body', join(dir, 'shots.md'), '--request', join(dir, 'request.json')).status, 1);
  writeFileSync(join(dir, 'missing.json'), JSON.stringify({ params: { template: join(dir, 'no-such-template.md') } }));
  assert.equal(node('--body', join(dir, 'body.md'), '--request', join(dir, 'missing.json')).status, 2);
  assert.equal(node('--title', '--body', join(dir, 'body.md')).status, 2);
  assert.equal(node('--body', join(dir, 'body.md'), '--guideline').status, 2);
});

test("a repo template's own lines and HTML blocks are not the writer's wording", () => {
  const template = join(mkdtempSync(join(tmpdir(), 'message-lint-template-')), 'pull_request_template.md');
  writeFileSync(template, '## What does this PR do?\n\n## 📝 Notes\n\n- [ ] This PR has tests\n\n<details>\n<summary>Logs</summary>\n</details>\n');
  const body = `## What does this PR do?\n\nThe cart counts its items directly.\n\n## 📝 Notes\n\nNone.\n\n- [ ] This PR has tests\n\n<details>\n<summary>Logs</summary>\n</details>\n\n---\n\n${FOOTER}\n`;
  assert.deepEqual(lintBody(body, { template }), []);
  assert.match(lintBody(body.replace('The cart counts', 'This PR counts'), { template }).join('\n'), /"This PR" is filler/);
});

test('a relative template is read from the request repository, and a missing one exits 2', () => {
  const repo = mkdtempSync(join(tmpdir(), 'message-lint-repo-'));
  mkdirSync(join(repo, '.github'));
  writeFileSync(join(repo, '.github/pull_request_template.md'), '## Summary\n');
  writeFileSync(join(repo, 'body.md'), `## Summary\n\nThe cart counts its items directly.\n\n---\n\n${FOOTER}\n`);
  writeFileSync(join(repo, 'request.json'), JSON.stringify({ repo, params: { template: '.github/pull_request_template.md' } }));
  const node = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', cwd: tmpdir() });
  assert.equal(node('--body', join(repo, 'body.md'), '--request', join(repo, 'request.json')).status, 0);
  writeFileSync(join(repo, 'request.json'), JSON.stringify({ repo, params: { template: 'missing.md' } }));
  const missing = node('--body', join(repo, 'body.md'), '--request', join(repo, 'request.json'));
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /cannot read the template .*missing\.md/);
});

test('a long line built to make a regex backtrack is checked fast', () => {
  const dir = mkdtempSync(join(tmpdir(), 'message-lint-redos-'));
  const template = join(dir, 'pull_request_template.md');
  const attack = `<a -=${'"" -='.repeat(5000)}`;
  const heading = `## ${' '.repeat(20000)}x${' '.repeat(20000)}#`;
  const link = `[a](${'<'.repeat(20000)}`;
  writeFileSync(template, `## Summary\n\n${attack}\n\n${heading}\n`);
  const start = process.hrtime.bigint();
  lintBody(`## Summary\n\n${attack}\n\n${link}\n\n${heading}\n\n---\n\n${FOOTER}\n`, { template });
  lintTitle(`feat(cart): ${'a'.repeat(50000)}`);
  assert.ok(Number(process.hrtime.bigint() - start) / 1e6 < 500, 'the checks took longer than 500 ms');
});

test('HTML tags and headings with closing marks are read as before', () => {
  const template = join(mkdtempSync(join(tmpdir(), 'message-lint-tags-')), 'pull_request_template.md');
  writeFileSync(template, '## Summary ##\n\n<details open>\n<img src="x.png" alt="the cart">\n<What changes, in one sentence.>\n');
  const body = `## Summary\n\nThe cart counts its items directly.\n\n<details open>\n<img src="x.png" alt="the cart">\n\n---\n\n${FOOTER}\n`;
  assert.deepEqual(lintBody(body, { template }), []);
  assert.match(lintBody(body.replace('directly.', 'directly.\n\n<What changes, in one sentence.>'), { template }).join('\n'), /replace the template's placeholder/);
});

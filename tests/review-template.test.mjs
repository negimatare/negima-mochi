import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, sh, tempDir } from './eval-fixture.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/skills/review/scripts/select-reviewers.mjs', import.meta.url));
const TEMPLATE = readFileSync(new URL('../plugins/mochi/skills/setup-project/assets/review-template.md', import.meta.url), 'utf8');

const write = (dir, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};

// The template as setup fills it: each backticked placeholder of a section
// becomes a real path.
const filled = (paths) => {
  let section = null;
  return TEMPLATE.split('\n')
    .map((line) => {
      section = line.match(/^## (.+)$/)?.[1] ?? section;
      return line.replace(/`<[^>`]+>[^`]*`/, () => `\`${paths[section]}\``);
    })
    .join('\n');
};

test('the review template uses the headings that select-reviewers reads', () => {
  const headings = TEMPLATE.split('\n').filter((line) => line.startsWith('## ')).map((line) => line.slice(3));
  assert.deepEqual(headings, ['What failure looks like', 'Sensitive paths (the deepest review that review_depth allows)', 'Skip']);

  const reviewMd = filled({
    'What failure looks like': 'server/',
    'Sensitive paths (the deepest review that review_depth allows)': 'server/billing/',
    Skip: '**/__snapshots__/**',
  });
  assert.doesNotMatch(reviewMd, /`</);

  const dir = tempDir('review-template-');
  sh(dir, 'git init -q -b main && git config user.email shop@example.com && git config user.name Shop');
  write(dir, { 'README.md': '# Shop\n', 'REVIEW.md': reviewMd });
  sh(dir, 'git add -A && git commit -q -m base && git switch -q -c feat/x');
  write(dir, { 'server/billing/fees.ts': 'export const fee = 2;\n', 'web/__snapshots__/cart.snap': 'snapshot\n' });
  sh(dir, 'git add -A && git commit -q -m change');

  const result = spawnSync(process.execPath, [SCRIPT, '--base', 'main', '--head', 'HEAD', '--ceiling', 'deep'], { cwd: dir, encoding: 'utf8', env: ENV });
  assert.equal(result.status, 0, result.stderr);
  const json = JSON.parse(result.stdout);
  assert.equal(json.depth, 'deep');
  assert.equal(json.reason, 'a sensitive path of REVIEW.md: server/billing/fees.ts (server/billing/)');
  assert.ok(json.skipped.includes('web/__snapshots__/cart.snap (REVIEW.md skip: **/__snapshots__/**)'), json.skipped.join('\n'));
});

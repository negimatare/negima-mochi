import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { addedLines, movedLine, newLineAt, numbered, removedLines, shownLines } from '../plugins/mochi/skills/review/scripts/diff-lines.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/skills/review/scripts/diff-lines.mjs', import.meta.url));

const PLAIN = [
  'diff --git a/src/cart.ts b/src/cart.ts',
  'index 1111111..2222222 100644',
  '--- a/src/cart.ts',
  '+++ b/src/cart.ts',
  '@@ -10,4 +10,5 @@ export const total',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  '+const c = 4;',
  ' const d = 5;',
  ' const e = 6;',
  'diff --git a/src/new.ts b/src/new.ts',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/src/new.ts',
  '@@ -0,0 +1,2 @@',
  '+export const x = 1;',
  '+export const y = 2;',
  '\\ No newline at end of file',
  'diff --git a/src/old.ts b/src/old.ts',
  'deleted file mode 100644',
  '--- a/src/old.ts',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-gone',
  '',
].join('\n');

test('a numbered diff puts each line\'s new-file number in front, and blanks for a removed line', () => {
  const lines = numbered(PLAIN).split('\n');

  assert.deepEqual(lines.slice(4, 11), [
    '@@ -10,4 +10,5 @@ export const total',
    '    10  const a = 1;',
    '       -const b = 2;',
    '    11 +const b = 3;',
    '    12 +const c = 4;',
    '    13  const d = 5;',
    '    14  const e = 6;',
  ]);
  assert.deepEqual(lines.slice(16, 19), ['     1 +export const x = 1;', '     2 +export const y = 2;', '\\ No newline at end of file']);
  assert.equal(lines[24], '       -gone');
  assert.equal(lines[0], 'diff --git a/src/cart.ts b/src/cart.ts');
});

test('the readers give the same lines from a plain and from a numbered diff', () => {
  const twice = numbered(PLAIN);

  assert.deepEqual([...addedLines(twice)], [...addedLines(PLAIN)]);
  assert.deepEqual([...removedLines(twice)], [...removedLines(PLAIN)]);
  assert.deepEqual([...addedLines(PLAIN).get('src/cart.ts')], [[11, 'const b = 3;'], [12, 'const c = 4;']]);
  assert.equal(addedLines(PLAIN).has('src/old.ts'), false);
  assert.deepEqual([...removedLines(PLAIN).get('src/old.ts')], [[1, 'gone']]);
  assert.equal(numbered(twice), twice);
});

test('a plain context line that looks numbered stays plain: the hunk has a + line', () => {
  const diff = ['--- a/n.txt', '+++ b/n.txt', '@@ -1,2 +1,2 @@', '     41 +x', '-old', '+new', ''].join('\n');

  assert.deepEqual([...addedLines(diff).get('n.txt')], [[2, 'new']]);
});

test('a position in the diff maps to its new-file line only for an added or context line of the path', () => {
  assert.equal(newLineAt(PLAIN, 8, 'src/cart.ts'), 11);
  assert.equal(newLineAt(PLAIN, 6, 'src/cart.ts'), 10);
  assert.equal(newLineAt(PLAIN, 7, 'src/cart.ts'), null, 'a removed line');
  assert.equal(newLineAt(PLAIN, 5, 'src/cart.ts'), null, 'a hunk header');
  assert.equal(newLineAt(PLAIN, 17, 'src/cart.ts'), null, 'another path');
  assert.equal(newLineAt(PLAIN, 17, 'src/new.ts'), 1);
  assert.equal(newLineAt(numbered(PLAIN), 8, 'src/cart.ts'), 11);
});

test('the CLI prints the git diff numbered, with a quoted path unquoted', () => {
  const repo = mkdtempSync(join(tmpdir(), 'diff-lines-'));
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'test');
  git('config', 'user.email', 'test@example.invalid');
  writeFileSync(join(repo, 'prix café.txt'), 'a\nb\nc\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  const from = git('rev-parse', 'HEAD');
  writeFileSync(join(repo, 'prix café.txt'), 'a\nB\nc\nd\n');

  const run = spawnSync(process.execPath, [SCRIPT, '--numbered', from, '--', 'prix café.txt'], { cwd: repo, encoding: 'utf8' });
  rmSync(repo, { recursive: true, force: true });

  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^ {5}2 \+B$/m);
  assert.match(run.stdout, /^ {5}4 \+d$/m);
  assert.deepEqual([...addedLines(run.stdout).get('prix café.txt')], [[2, 'B'], [4, 'd']]);
});

test('the CLI refuses wrong arguments with exit 2', () => {
  for (const args of [[], ['HEAD'], ['--numbered', 'HEAD'], ['--numbered', '--', 'a.ts'], ['--numbered', '-x', '--', 'a.ts']]) {
    const run = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
    assert.equal(run.status, 2, args.join(' '));
    assert.match(run.stderr, /usage: node diff-lines\.mjs --numbered/);
  }
});

test('shownLines gives the added and the context lines by their new number, and none of a deleted file', () => {
  const shown = shownLines(PLAIN);
  assert.deepEqual([...shown].map(([path, lines]) => [path, [...lines]]), [['src/cart.ts', [10, 11, 12, 13, 14]], ['src/new.ts', [1, 2]]]);
});

test('movedLine follows a line through the hunks before it, and gives null for one that is gone', () => {
  assert.deepEqual([9, 10, 11, 12, 13].map((line) => movedLine(PLAIN, 'src/cart.ts', line)), [9, 10, null, 13, 14]);
  assert.equal(movedLine(PLAIN, 'src/old.ts', 1), null);
  assert.equal(movedLine(PLAIN, 'src/other.ts', 7), 7);
});

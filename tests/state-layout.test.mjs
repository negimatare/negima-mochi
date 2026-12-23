// The move of the old state folders into .mochi/, and the helpers that
// create .mochi/ with its .gitignore.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, sh, tempDir } from './eval-fixture.mjs';
import { migrate } from '../plugins/mochi/scripts/state-layout.mjs';

const HOOK = fileURLToPath(new URL('../plugins/mochi/scripts/state-layout.mjs', import.meta.url));
const DIRS = fileURLToPath(new URL('../plugins/mochi/scripts/state-dirs.mjs', import.meta.url));
const write = (dir, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};
// A repository whose own .gitignore ignores the old folders, as setup used to
// propose, with one commit; `files` are written after it, not tracked.
const repo = (files = {}) => {
  const dir = tempDir('state-layout-');
  sh(dir, 'git init -q -b main');
  write(dir, { '.gitignore': '.plans/\n.reviews/\n', 'README.md': '# Shop\n' });
  sh(dir, 'git add -A && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m base');
  write(dir, files);
  return dir;
};
const hook = (cwd) => spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd }), encoding: 'utf8', env: ENV });

test('both old folders move into .mochi/, the line names them, and git shows nothing', () => {
  const dir = repo({ '.plans/20261101-fee.md': '# Fee\n', '.reviews/REV-20261101-42.json': '{}\n' });
  mkdirSync(join(dir, 'web'));
  const result = hook(join(dir, 'web'));
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), { systemMessage: 'mochi moved .plans/ to .mochi/plans/ and .reviews/ to .mochi/reviews/' });
  assert.equal(readFileSync(join(dir, '.mochi/plans/20261101-fee.md'), 'utf8'), '# Fee\n');
  assert.ok(existsSync(join(dir, '.mochi/reviews/REV-20261101-42.json')));
  assert.equal(existsSync(join(dir, '.plans')), false);
  assert.equal(readFileSync(join(dir, '.mochi/.gitignore'), 'utf8'), '*\n');
  // Without the project's own ignore lines, too: .mochi/ ignores itself.
  sh(dir, 'git rm -q --cached .gitignore && rm .gitignore && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m "no ignore"');
  assert.equal(sh(dir, 'git status --porcelain'), '');
});

test('a destination that exists is left alone, with the reason', () => {
  const dir = repo({ '.reviews/REV-old.json': '{"old":1}\n', '.mochi/reviews/REV-new.json': '{"new":1}\n' });
  assert.equal(migrate(dir), '.reviews/ stays: .mochi/reviews/ already exists');
  assert.ok(existsSync(join(dir, '.reviews/REV-old.json')));
  assert.equal(readFileSync(join(dir, '.mochi/reviews/REV-new.json'), 'utf8'), '{"new":1}\n');
});

test('a folder that git tracks, or a link, stays; a .mochi/ that is not the kit own gets nothing', () => {
  const tracked = repo();
  write(tracked, { '.plans/kept.md': '# Kept\n', '.reviews/REV-1.json': '{}\n' });
  sh(tracked, 'git add -f .plans && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m "plans in git"');
  assert.match(migrate(tracked), /^mochi moved \.reviews\/ to \.mochi\/reviews\/; \.plans\/ stays: git tracks \.plans\/kept\.md/);
  assert.ok(existsSync(join(tracked, '.plans/kept.md')));

  const linked = repo();
  const elsewhere = tempDir('state-layout-elsewhere-');
  symlinkSync(elsewhere, join(linked, '.plans'));
  assert.match(migrate(linked), /^\.plans\/ stays: \.plans is a symbolic link$/);

  const hostile = repo({ '.mochi/plans/planted.md': '# Planted\n' });
  sh(hostile, 'git add -f .mochi && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m planted');
  write(hostile, { '.plans/mine.md': '# Mine\n' });
  assert.match(migrate(hostile), /^mochi moved nothing into \.mochi\/: it is not the kit's own \(git tracks \.mochi\/plans\/planted\.md/);
  assert.ok(existsSync(join(hostile, '.plans/mine.md')));
});

test('nothing to move, or no git, prints nothing; a folder another session moved first is no error', () => {
  const dir = repo();
  assert.deepEqual([hook(dir).status, hook(dir).stdout], [0, '']);
  assert.equal(existsSync(join(dir, '.mochi')), false, 'no .mochi/ when there is nothing to move');
  const nogit = tempDir('state-layout-nogit-');
  write(nogit, { '.plans/a.md': '# A\n' });
  assert.deepEqual([hook(nogit).status, hook(nogit).stdout], [0, '']);
  assert.ok(existsSync(join(nogit, '.plans/a.md')));
  // Two sessions at once: both see .plans/, and the first one moves it.
  const raced = repo({ '.plans/a.md': '# A\n' });
  const first = migrate(raced);
  assert.equal(first, 'mochi moved .plans/ to .mochi/plans/');
  sh(raced, 'mkdir .plans && rmdir .plans');
  assert.equal(migrate(raced), null);
  const result = spawnSync(process.execPath, [HOOK], { input: 'not JSON', encoding: 'utf8', env: ENV });
  assert.deepEqual([result.status, result.stdout], [0, '']);
});

test('ensure: creates the folder and the .gitignore, and refuses a .mochi/ that is not the kit own', () => {
  const dir = repo();
  mkdirSync(join(dir, 'web'));
  const made = spawnSync(process.execPath, [DIRS, 'ensure', 'plans'], { cwd: join(dir, 'web'), encoding: 'utf8', env: ENV });
  assert.equal(made.status, 0, made.stderr);
  assert.equal(made.stdout.trim(), join(sh(dir, 'git rev-parse --show-toplevel').trim(), '.mochi/plans'));
  assert.equal(readFileSync(join(dir, '.mochi/.gitignore'), 'utf8'), '*\n');
  const hostile = repo({ '.mochi/x': 'x\n' });
  sh(hostile, 'git add -f .mochi && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m planted');
  const refused = spawnSync(process.execPath, [DIRS, 'ensure', 'reviews'], { cwd: hostile, encoding: 'utf8', env: ENV });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /not the kit's own \(git tracks \.mochi\/x/);
  assert.equal(existsSync(join(hostile, '.mochi/reviews')), false);
  assert.equal(spawnSync(process.execPath, [DIRS, 'ensure', 'runs'], { cwd: dir, encoding: 'utf8', env: ENV }).status, 2);
});

test("every eval fixture's link into the state folder goes through .mochi/", () => {
  const evals = fileURLToPath(new URL('../plugins/mochi/evals/', import.meta.url));
  const links = sh(evals, 'grep -rhoE "ln -s \\"\\.\\./\\.[a-z]+/[a-z]*" --include=fixture.sh . || true').trim().split('\n').filter(Boolean);
  assert.ok(links.length >= 15, `found ${links.length} links`);
  for (const link of links) assert.match(link, /\.\.\/\.mochi\/(plans|reviews)/, link);
});

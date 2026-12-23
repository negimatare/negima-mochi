// PostToolUse: run the project's own ESLint with --fix on the files Claude just
// wrote, so property order is fixed and boundary violations surface at once.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writtenFiles } from './bash-call.mjs';
import { isReactFluentPackage, nearestPackageDir } from './stack.mjs';

const configNames = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((extension) => `eslint.config.${extension}`);
const configDirOf = (file) => {
  let dir = dirname(file);
  while (!configNames.some((name) => existsSync(join(dir, name)))) {
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
  return dir;
};

// The cause comes after the linter's own first line ("Oops! Something went
// wrong!"), so the note keeps the last lines.
const cause = (result) => {
  const lines = `${result.stdout}\n${result.stderr}`.split('\n').map((line) => line.trim()).filter(Boolean);
  return lines.length ? lines.slice(-5).join(' / ').slice(0, 400).trim() : `exit ${result.status}`;
};

const input = JSON.parse(readFileSync(0, 'utf8'));
const filesByDir = new Map();
for (const file of writtenFiles(input)) {
  if (!/\.(c|m)?(j|t)sx?$/.test(file) || !isReactFluentPackage(nearestPackageDir(dirname(file)))) continue;
  const dir = configDirOf(file);
  if (dir) filesByDir.set(dir, [...(filesByDir.get(dir) ?? []), file]);
}

// A linter that exits 1 left problems: block, so Claude fixes them. One that
// crashes (a broken config, exit 2) gets a note for Claude that does not
// block; one that cannot start stays silent.
const problems = [];
const notes = [];
for (const [dir, files] of filesByDir) {
  const eslint = join(dir, 'node_modules', '.bin', 'eslint');
  if (!existsSync(eslint)) continue;
  const result = spawnSync(eslint, ['--fix', '--no-warn-ignored', ...files], { cwd: dir, encoding: 'utf8' });
  if (result.error || result.status === 0) continue;
  const linted = files.length === 1 ? files[0] : `${files.length} files in ${dir}`;
  if (result.status === 1) problems.push(`ESLint still reports problems in ${linted} after --fix:\n${result.stdout}${result.stderr}`);
  else notes.push(`ESLint could not run on ${linted}: ${cause(result)}`);
}

// Claude Code reads the JSON only on exit 0, so beside problems a note goes
// to stderr too.
if (problems.length) {
  process.stderr.write([...problems, ...notes].join('\n'));
  process.exit(2);
}
if (notes.length)
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: notes.join('\n') } }));

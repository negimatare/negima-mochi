// PostToolUse: run the project's own Ruff with --fix on the Python files Claude
// just wrote, so import order and fixable rules settle at once and the rest
// surface while the change is fresh.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { writtenFiles } from './bash-call.mjs';
import { findTool, isFastApiProject, nearestProjectDir, virtualenvBins } from './stack.mjs';

// The cause comes after the linter's own first line ("ruff failed"), so the
// note keeps the last lines.
const cause = (result) => {
  const lines = `${result.stdout}\n${result.stderr}`.split('\n').map((line) => line.trim()).filter(Boolean);
  return lines.length ? lines.slice(-5).join(' / ').slice(0, 400).trim() : `exit ${result.status}`;
};

const input = JSON.parse(readFileSync(0, 'utf8'));
const filesByProject = new Map();
for (const file of writtenFiles(input)) {
  if (!/\.pyi?$/.test(file)) continue;
  const projectDir = nearestProjectDir(dirname(file));
  if (isFastApiProject(projectDir)) filesByProject.set(projectDir, [...(filesByProject.get(projectDir) ?? []), file]);
}

// A linter that exits 1 left problems: block, so Claude fixes them. One that
// crashes (a broken config, exit 2) gets a note for Claude that does not
// block; one that cannot start stays silent.
const problems = [];
const notes = [];
for (const [projectDir, files] of filesByProject) {
  const ruff = findTool(virtualenvBins(projectDir), 'ruff');
  if (!ruff) continue;
  // --force-exclude keeps the project's exclude list in force for a file named
  // on the command line, such as a generated client.
  const result = spawnSync(ruff, ['check', '--fix', '--force-exclude', '--output-format', 'concise', ...files], {
    cwd: projectDir,
    encoding: 'utf8',
  });
  if (result.error || result.status === 0) continue;
  const linted = files.length === 1 ? files[0] : `${files.length} files in ${projectDir}`;
  if (result.status === 1) problems.push(`Ruff still reports problems in ${linted} after --fix:\n${result.stdout}${result.stderr}`);
  else notes.push(`Ruff could not run on ${linted}: ${cause(result)}`);
}

// Claude Code reads the JSON only on exit 0, so beside problems a note goes
// to stderr too.
if (problems.length) {
  process.stderr.write([...problems, ...notes].join('\n'));
  process.exit(2);
}
if (notes.length)
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: notes.join('\n') } }));

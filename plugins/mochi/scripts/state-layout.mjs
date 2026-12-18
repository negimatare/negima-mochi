// SessionStart: moves the kit's old state folders into .mochi/, the one
// folder that ignores itself: .plans/ to .mochi/plans/ and .reviews/ to
// .mochi/reviews/, at the top folder of the session's repository. It says so
// in one line, as a `systemMessage`, which reaches the person and not
// Claude's context.
//
// It moves nothing into a .mochi/ that is not the kit's own, and it leaves a
// folder in place that git tracks or that is a symbolic link (state-dirs.mjs),
// or whose destination already exists: it names the reason. Before a move,
// it writes .mochi/.gitignore, so git never shows the moved folder. It prints
// nothing when there is nothing to move, does nothing outside a git
// repository, and always exits 0: another session that moved a folder first
// leaves nothing to move.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureMochi, hostileState } from './state-dirs.mjs';

const OLD = [
  ['.plans', 'plans'],
  ['.reviews', 'reviews'],
];
const present = (path) => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

// The line to show, or null when there was nothing to move.
export const migrate = (root) => {
  const old = OLD.filter(([name]) => present(join(root, name)));
  if (!old.length) return null;
  const hostile = ensureMochi(root);
  if (hostile) return `mochi moved nothing into .mochi/: it is not the kit's own (${hostile})`;
  const moved = [];
  const stays = [];
  for (const [name, sub] of old) {
    const to = join('.mochi', sub);
    const reason = hostileState(root, name);
    if (reason) {
      stays.push(`${name}/ stays: ${reason}`);
      continue;
    }
    if (present(join(root, to))) {
      stays.push(`${name}/ stays: ${to}/ already exists`);
      continue;
    }
    try {
      renameSync(join(root, name), join(root, to));
      moved.push(`${name}/ to ${to}/`);
    } catch (error) {
      // Another session moved it first: nothing is left to move.
      if (error.code !== 'ENOENT') stays.push(`${name}/ stays: ${error.message}`);
    }
  }
  const parts = [...(moved.length ? [`mochi moved ${moved.join(' and ')}`] : []), ...stays];
  return parts.length ? parts.join('; ') : null;
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const cwd = typeof input.cwd === 'string' && existsSync(input.cwd) ? input.cwd : process.cwd();
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const line = migrate(root);
    if (line) console.log(JSON.stringify({ systemMessage: line }));
  } catch {}
  process.exit(0);
}

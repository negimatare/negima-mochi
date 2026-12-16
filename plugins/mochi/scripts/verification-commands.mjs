// The verification commands for a change, from the CLAUDE.md that owns each
// changed path: the facts that a coordinator puts in a role's request, and
// that the committer runs, so that both name the same commands.
//
//   node verification-commands.mjs [--repo <path>] <path>...
//
// For each path, the nearest CLAUDE.md counts, as in the stack plugins'
// hooks (claude-md.mjs): its first `bash` block under `## Verification`. One
// without such a block gives no commands. A command of a CLAUDE.md below the
// repository root runs from its folder, so it gets `cd <folder> && ` in
// front. `runtime` is the first command under `## Runtime check` in those
// files, or null.
//
// Prints JSON { "verify": [...], "runtime": ... } and exits 0. Outside a git
// repository it exits 1. Wrong arguments exit 2.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandsOf, verificationCommands } from './claude-md.mjs';

export function commandsFor(root, paths) {
  const verify = [];
  let runtime = null;
  const seen = new Set();
  for (const path of paths) {
    const abs = existsSync(path) ? realpathSync(path) : resolve(root, path);
    let fromDir = existsSync(abs) && statSync(abs).isDirectory() ? abs : dirname(abs);
    while (!existsSync(fromDir) && fromDir.startsWith(root)) fromDir = dirname(fromDir);
    const found = verificationCommands(fromDir, root);
    if (!found || seen.has(found.dir)) continue;
    seen.add(found.dir);
    const prefix = found.dir === root ? '' : `cd ${relative(root, found.dir)} && `;
    verify.push(...found.commands.map((command) => `${prefix}${command}`));
    const [check] = found.error ? [] : commandsOf(readFileSync(join(found.dir, 'CLAUDE.md'), 'utf8'), 'Runtime check');
    if (check && runtime === null) runtime = `${prefix}${check}`;
  }
  return { verify, runtime };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--repo');
  const paths = at === -1 ? args : args.filter((_, index) => index !== at && index !== at + 1);
  if ((at !== -1 && !args[at + 1]) || !paths.length) {
    console.error('usage: node verification-commands.mjs [--repo <path>] <path>...');
    process.exit(2);
  }
  let root;
  try {
    root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: at === -1 ? process.cwd() : args[at + 1], encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    console.error('verification-commands: not in a git repository.');
    process.exit(1);
  }
  console.log(JSON.stringify(commandsFor(realpathSync(root), paths.map((path) => resolve(path)))));
}

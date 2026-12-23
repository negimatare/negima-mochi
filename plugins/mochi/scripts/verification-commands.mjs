// The verification commands for a change, from the CLAUDE.md that owns each
// changed path: the facts that a coordinator puts in a role's request, and
// that the committer runs, so that both name the same commands.
//
//   node verification-commands.mjs [--repo <path>] [--verified <step folder>] <path>...
//
// For each path, the nearest CLAUDE.md counts, as in the stack plugins'
// hooks (claude-md.mjs): its first `bash` block under `## Verification`. One
// without such a block gives no commands. A command of a CLAUDE.md below the
// repository root runs from its folder, so it gets `cd <folder> && ` in
// front. `runtime` is the first command under `## Runtime check` in those
// files, or null.
//
// With --verified, the step folder of a role that already ran the checks
// (a builder): a command that its result.json gives with exit 0 is left out
// of `verify` when its `outputs.tree` is the hash of the working tree now
// (tree-hash.mjs), and listed in `verified` as { command, tree }. A result
// that fails the role contract's check, or another tree, skips nothing, and
// stderr says why. This is the committer's skip of a check that already
// passed, as a fact from a script.
//
// Prints JSON { "verify": [...], "runtime": ... } (and "verified" with the
// flag) and exits 0. A CLAUDE.md
// that cannot be read, or a path outside the repository, exits 1 with the
// reason, and so does a folder outside a git repository. Wrong arguments
// exit 2.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandsOf, verificationCommands } from './claude-md.mjs';
import { inside, realPath } from './real-path.mjs';
import { checkStep } from './role-result-check.mjs';
import { treeHash } from './tree-hash.mjs';

// A folder in a `cd` prefix, quoted for the shell when it needs it.
const shellWord = (word) => (/^[\w./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

export function commandsFor(root, paths) {
  const verify = [];
  let runtime = null;
  const seen = new Set();
  for (const path of paths) {
    const abs = realPath(resolve(root, path));
    if (!inside(root, abs)) throw new Error(`${path} is outside the repository ${root}.`);
    let fromDir = existsSync(abs) && statSync(abs).isDirectory() ? abs : dirname(abs);
    while (!existsSync(fromDir)) fromDir = dirname(fromDir);
    const found = verificationCommands(fromDir, root);
    if (found?.error) throw new Error(`could not read ${join(found.dir, 'CLAUDE.md')}: ${found.error}`);
    if (!found || seen.has(found.dir)) continue;
    seen.add(found.dir);
    const prefix = found.dir === root ? '' : `cd ${shellWord(relative(root, found.dir))} && `;
    verify.push(...found.commands.map((command) => `${prefix}${command}`));
    const [check] = commandsOf(readFileSync(join(found.dir, 'CLAUDE.md'), 'utf8'), 'Runtime check');
    if (check && runtime === null) runtime = `${prefix}${check}`;
  }
  return { verify, runtime };
}

// Splits `verify` by the checks that the step folder's result already passed
// on the working tree as it is now. Returns { verify, verified, reason }:
// reason says why nothing was skipped, or is null.
export function skipVerified(root, verify, folder) {
  const none = (reason) => ({ verify, verified: [], reason });
  const { problems, result } = checkStep(folder);
  if (problems.length) return none(`${folder} fails the role check (${problems[0]}), so nothing is skipped.`);
  const tree = result.outputs?.tree;
  if (result.status !== 'DONE' || typeof tree !== 'string') return none(`${folder} is not a DONE result with outputs.tree, so nothing is skipped.`);
  const now = treeHash({ root });
  if (now !== tree) return none(`the tree is ${now}, not ${tree} as in ${folder}, so nothing is skipped.`);
  const passed = new Set(
    result.evidence.filter((item) => item && typeof item === 'object' && item.exit === 0 && typeof item.command === 'string').map((item) => item.command),
  );
  return {
    verify: verify.filter((command) => !passed.has(command)),
    verified: verify.filter((command) => passed.has(command)).map((command) => ({ command, tree })),
    reason: null,
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flags = {};
  const paths = [];
  for (let index = 0; index < args.length; index++)
    if (['--repo', '--verified'].includes(args[index])) flags[args[index]] = args[++index];
    else paths.push(args[index]);
  if (Object.values(flags).some((value) => !value) || !paths.length) {
    console.error('usage: node verification-commands.mjs [--repo <path>] [--verified <step folder>] <path>...');
    process.exit(2);
  }
  let root;
  try {
    root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: flags['--repo'] ?? process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    console.error('verification-commands: not in a git repository.');
    process.exit(1);
  }
  try {
    const real = realpathSync(root);
    const found = commandsFor(real, paths.map((path) => resolve(path)));
    if (!flags['--verified']) console.log(JSON.stringify(found));
    else {
      const { verify, verified, reason } = skipVerified(real, found.verify, resolve(flags['--verified']));
      if (reason) console.error(`verification-commands: ${reason}`);
      console.log(JSON.stringify({ verify, runtime: found.runtime, verified }));
    }
  } catch (error) {
    console.error(`verification-commands: ${error.message}`);
    process.exit(1);
  }
}

// The hash of the working tree as a commit of every change would record it,
// without the working state in .mochi/plans/ and .mochi/reviews/: the tree that `git add
// -A` writes, through a temporary index, so the real index and the files
// stay as they are. A role that verified its change gives this hash with its
// result, and the committer skips the checks that already passed on the same
// hash. The eval observer computes its tree with the same function.
//
//   node tree-hash.mjs [--repo <path>] [--patch <file>]
//
// Prints the tree hash and exits 0. With --patch, it also writes the binary
// diff of that tree against HEAD, new files included, which
// `git apply -R --binary <file>` takes back out of the working tree; when
// that tree is HEAD's, it writes no file and says so on stderr, since git
// refuses an empty patch. Outside a git repository it exits 1. Wrong
// arguments exit 2.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The kit's state folder, and the old folders of a repository not moved yet.
const WORKING_STATE = ['.mochi', '.plans', '.reviews'];

const plainGit = (root) => (args, options = {}) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 30, ...options }).replace(/\n$/, '');

// `git` runs a git command in the repository and returns its output; the
// observer passes its own, with the settings that start a command off. The
// temporary index goes in `indexDir`, which git must ignore: the eval
// sandbox refuses writes in $TMPDIR.
//
// With `patch`, it returns { tree, patched }: patched is false when the tree
// is HEAD's and no patch was written.
export function treeHash({ root, git = plainGit(root), indexDir = join(root, '.mochi'), patch } = {}) {
  mkdirSync(indexDir, { recursive: true });
  // .mochi/ holds the runs of the roles: git ignores it, as role-step.mjs
  // makes sure, so that the index file is not part of the tree.
  const ignore = join(root, '.mochi/.gitignore');
  if (indexDir === join(root, '.mochi') && !existsSync(ignore)) writeFileSync(ignore, '*\n');
  const index = join(indexDir, `tree-${process.pid}.index`);
  rmSync(index, { force: true });
  // A copy of the real index: git then hashes only the files that changed.
  // The copy keeps the real index's times, or git takes a file changed in
  // the same second as the index, with the same size, as unchanged.
  const real = resolve(root, git(['rev-parse', '--git-path', 'index']));
  if (existsSync(real)) {
    copyFileSync(real, index);
    const { atime, mtime } = statSync(real);
    utimesSync(index, atime, mtime);
  }
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    git(['add', '-A'], { env });
    git(['rm', '-r', '-q', '--cached', '--ignore-unmatch', ...WORKING_STATE], { env });
    const tree = git(['write-tree'], { env });
    if (!patch) return tree;
    const diff = git(['diff', '--cached', '--binary', '--no-color', '--no-ext-diff', 'HEAD'], { env });
    if (diff) writeFileSync(patch, `${diff}\n`);
    return { tree, patched: diff !== '' };
  } finally {
    rmSync(index, { force: true });
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const at = args.indexOf(flag);
    return at === -1 ? undefined : args[at + 1];
  };
  const known = ['--repo', '--patch'];
  if (args.some((arg, at) => arg.startsWith('--') ? !known.includes(arg) || !args[at + 1] : !known.includes(args[at - 1]))) {
    console.error('usage: node tree-hash.mjs [--repo <path>] [--patch <file>]');
    process.exit(2);
  }
  let root;
  try {
    root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: value('--repo') ?? process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    console.error('tree-hash: not in a git repository.');
    process.exit(1);
  }
  const patch = value('--patch') && resolve(value('--patch'));
  if (!patch) console.log(treeHash({ root }));
  else {
    const { tree, patched } = treeHash({ root, patch });
    if (!patched) console.error(`tree-hash: the tree is HEAD's, so there is no change to save; ${value('--patch')} not written.`);
    console.log(tree);
  }
}

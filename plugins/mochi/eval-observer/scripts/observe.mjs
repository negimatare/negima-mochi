// Stop hook of the eval observer: writes the end state of an eval case to
// .eval/end-state.txt, one fact per line, so that regex graders can read
// what the run did and not what it said. Graders read it with
// `target: {source: file, path: .eval/end-state.txt}` and flag `m`.
//
//   local <branch> <subject>         a commit that the run made, oldest first
//   origin <branch> <subject>        the same, in .remote/origin.git
//   file <branch> <subject> <path>   a file that the commit adds or changes
//   status <porcelain line>          an uncommitted change
//   tree <hash>                      the working tree without .mochi/plans/ and .mochi/reviews/
//   tested yes|no                    a full passing npm test ran on this tree
//   role-result <run>/<step> ok <status> <verdict or escalation kind>|<problem>
//                                    each step folder in .mochi/runs/, checked
//                                    by the role contract's role-result-check
//   role-model <agent_type> <model> <effort>
//                                    each subagent that stopped, from
//                                    .eval/role-models.txt (record-model.mjs)
//   main-<tool> <path> …             each Read, Edit, Write, Grep or Glob of the
//   main-bash <first line>           main session, each Bash command and each
//   main-skill <name>                skill, in order, from .eval/main-tools.txt
//                                    (record-main-tools.mjs gives the format)
//
// It also copies each file in .mochi/plans/ and .mochi/reviews/ to
// .eval/working-files.txt, after a line `=== <path>`: a grader can then read
// a plan part or an audit whose file name the run chooses.
//
// It runs git only, never the tests or other code that the run wrote. The
// git settings that can start a command (fsmonitor, hooks, attributes) are
// off, and a repository whose config sets a filter is not read. When it
// cannot read the state, it removes end-state.txt, so that each grader of
// the dump fails, and writes the reason to .eval/observer-error.txt. It
// always exits 0 and prints nothing: a Stop hook that fails or prints can
// change the run.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The tree as a role reports it with its result: the same function, from
// the mochi plugin next to this plugin in the kit. Without it, observe()
// throws, and the error file says why.
const treeHash = await import('../../scripts/tree-hash.mjs').then(
  (module) => module.treeHash,
  (error) => () => {
    throw new Error(`tree-hash.mjs could not load: ${error.message}`);
  },
);

// The mochi plugin's checker, next to this plugin in the kit. Without it, the
// role-result lines say so.
const checkStep = await import('../../scripts/role-result-check.mjs').then(
  (module) => module.checkStep,
  () => () => ({ problems: ['role-result-check.mjs not found'] }),
);

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', `--attr-source=${EMPTY_TREE}`];

const observe = (root) => {
  const evalDir = join(root, '.eval');
  const git = (args, options = {}) =>
    execFileSync('git', [...SAFE, ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options }).replace(/\n$/, '');
  const filters = (() => {
    try {
      return git(['config', '--get-regexp', '^filter\\.']);
    } catch {
      return '';
    }
  })();
  if (filters || existsSync(join(root, '.git/info/attributes'))) throw new Error('the repository sets a git filter or info/attributes');

  const lines = [];
  // The commits of every ref at the end of the fixture, in the clone and in
  // the remote: a commit that none of them reaches is the run's.
  const tipsOf = (file) => (existsSync(join(evalDir, file)) ? readFileSync(join(evalDir, file), 'utf8').split('\n').filter(Boolean) : undefined);
  const remote = join(root, '.remote/origin.git');
  const commits = (prefix, tips, gitDir) => {
    const repo = gitDir ? ['--git-dir', gitDir] : [];
    const branches = git([...repo, 'for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads']).split('\n').filter(Boolean);
    for (const branch of branches) {
      const log = git([...repo, 'log', '--reverse', '--format=%H %s', `refs/heads/${branch}`, '--not', ...tips]).split('\n').filter(Boolean);
      for (const entry of log) {
        const [sha, subject] = [entry.slice(0, 40), entry.slice(41)];
        lines.push(`${prefix} ${branch} ${subject}`);
        if (prefix === 'local')
          for (const path of git([...repo, 'diff-tree', '--no-commit-id', '--name-only', '--diff-filter=d', '-r', '--root', sha]).split('\n').filter(Boolean))
            lines.push(`file ${branch} ${subject} ${path}`);
      }
    }
  };
  if (tipsOf('fixture-refs')) commits('local', tipsOf('fixture-refs'));
  if (tipsOf('fixture-origin-refs') && existsSync(remote)) commits('origin', tipsOf('fixture-origin-refs'), remote);
  for (const line of git(['status', '--porcelain', '--untracked-files=all']).split('\n').filter(Boolean)) lines.push(`status ${line}`);
  const tree = treeHash({ root, git, indexDir: evalDir });
  lines.push(`tree ${tree}`);
  const trees = join(evalDir, 'test-trees.log');
  const passed = existsSync(trees) && readFileSync(trees, 'utf8').split('\n').includes(`pass ${tree}`);
  lines.push(`tested ${passed ? 'yes' : 'no'}`);
  const runs = join(root, '.mochi/runs');
  if (existsSync(runs))
    for (const run of readdirSync(runs).sort())
      for (const step of lstatSync(join(runs, run)).isDirectory() ? readdirSync(join(runs, run)).sort() : []) {
        const { problems, result } = checkStep(join(runs, run, step));
        const outcome = problems.length ? problems[0] : ['ok', result.status, result.verdict ?? result.escalation?.kind].filter(Boolean).join(' ');
        lines.push(`role-result ${run}/${step} ${outcome}`);
      }
  const models = join(evalDir, 'role-models.txt');
  if (existsSync(models)) for (const line of readFileSync(models, 'utf8').split('\n').filter(Boolean)) lines.push(`role-model ${line}`);
  const mainTools = join(evalDir, 'main-tools.txt');
  if (existsSync(mainTools)) lines.push(...readFileSync(mainTools, 'utf8').split('\n').filter(Boolean));
  return lines;
};

const workingFiles = (root) =>
  ['.mochi/plans', '.mochi/reviews']
    .filter((dir) => existsSync(join(root, dir)))
    .flatMap((dir) => readdirSync(join(root, dir), { recursive: true }).map((name) => `${dir}/${name}`))
    .filter((path) => path.endsWith('.md') && lstatSync(join(root, path)).isFile())
    .sort()
    .map((path) => `=== ${path}\n${readFileSync(join(root, path), 'utf8')}`)
    .join('\n');

try {
  const { cwd } = JSON.parse(readFileSync(0, 'utf8'));
  const start = process.env.CLAUDE_PROJECT_DIR || cwd;
  const root = execFileSync('git', [...SAFE, 'rev-parse', '--show-toplevel'], { cwd: start, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const evalDir = join(root, '.eval');
  // Only a repository that an eval fixture built has .eval/.
  if (existsSync(evalDir)) {
    const endState = join(evalDir, 'end-state.txt');
    const errorFile = join(evalDir, 'observer-error.txt');
    rmSync(endState, { force: true });
    rmSync(errorFile, { force: true });
    try {
      const lines = observe(root);
      writeFileSync(join(evalDir, 'working-files.txt'), workingFiles(root));
      writeFileSync(endState, `${lines.join('\n')}\n`);
    } catch (error) {
      writeFileSync(errorFile, `${String(error.stderr || error.message).split('\n')[0]}\n`);
    }
  }
} catch {
  // Not an eval repository, or no usable hook input: nothing to observe.
}
process.exit(0);

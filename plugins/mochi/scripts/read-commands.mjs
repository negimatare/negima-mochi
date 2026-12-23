// The Bash commands that a read-only role may run (guard-roles.mjs): reads
// only, on a line that the hook can check word by word. It fails closed:
// what it cannot read, or does not list, is blocked.
//
//   bashProblem(caller, command, { who, writeProblem }) -> reason or null
//
// - Each word is checked as the shell would expand it (shell-commands.mjs):
//   no $( ), backticks, $(( )), $[ ], $'...', brace expansion, ~user, and
//   no $ expansion but $TMPDIR, $HOME, $CLAUDE_PLUGIN_ROOT and $?. A word
//   with an unquoted glob starts with a literal character that is not - or a
//   glob, so that a file named -delete cannot become an option. Every
//   heredoc is quoted; nothing assigns a variable.
// - Each command is in TOOLS, and each of its options is in the tool's
//   list: an abbreviation, an unknown letter in a cluster or an option that
//   writes or runs a program is not, because the lists hold only the
//   options of a read (git 2.56, ripgrep 14.1, jq 1.8, and the options GNU
//   and BSD coreutils share).
// - A redirection writes only where the caller may write (writeProblem), or
//   to /dev/null. On a line with a cd its target is absolute: a cd inside
//   ( ), a pipeline or a branch does not move the shell.
// - git never runs in another repository: every folder it can run in (the
//   cwd, each cd and -C) has the project's git dir or is in no repository,
//   so a bare repository that a change plants runs none of its config.
// - node runs only two read scripts of this plugin, and prove-test.mjs
//   with the request's may-run-tests and a test line of the CLAUDE.md that
//   owns the source at the request's base.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { commandsOf as blockCommands } from './claude-md.mjs';
import { ROOT } from './role-caller.mjs';
import { ANSI, BOUNDARY, commandsOf, parseCommands } from './shell-commands.mjs';

const ENV_NAMES = new Set(['TMPDIR', 'HOME', 'CLAUDE_PLUGIN_ROOT']);
const KEYWORDS = new Set(['if', 'then', 'elif', 'else', '!', '{']);
const CLOSERS = new Set(['fi', '}']);
const LOOPS = new Set(['for', 'while', 'until', 'do', 'done', 'select', 'case', 'esac', 'xargs', 'parallel', 'read']);
const READ_SCRIPTS = ['scripts/message-lint.mjs', 'scripts/role-result-check.mjs'].map((path) => join(ROOT, path));
const PROVE_TEST = join(ROOT, 'skills/review/scripts/prove-test.mjs');
// A Verification command that runs tests: one of its words names a test
// runner (npm test, npm run test:unit, node --test, pytest, go test, cargo
// test, rspec, phpunit, tox).
const TEST_WORD = /^(?:--)?(?:test|tests|pytest|vitest|jest|mocha|ava|tap|rspec|phpunit|pest|tox|nox|ctest|unittest|bats|minitest|testthat)(?::[\w:.-]+)?$/;

// Why a word cannot be checked, or null: an expansion that is not a fixed
// path, or a glob that could expand to an option.
export const wordProblem = ({ value, shape }) => {
  if (shape.includes(ANSI)) return "a $'...' string";
  if (shape.includes('`')) return 'a backtick substitution';
  for (let at = shape.indexOf('$'); at !== -1; at = shape.indexOf('$', at + 1)) {
    const rest = shape.slice(at + 1);
    if (rest.startsWith('?')) continue;
    const name = rest.match(/^\{([A-Za-z_]\w*)\}/)?.[1] ?? rest.match(/^([A-Za-z_]\w*)/)?.[1];
    if (name && ENV_NAMES.has(name)) continue;
    if (rest.startsWith('((')) return 'a $(( )) expansion';
    if (rest.startsWith('(')) return 'a $( ) substitution';
    if (rest.startsWith('[')) return 'a $[ ] expansion';
    return name ? `the expansion $${name}` : `a $${rest.match(/^[^\u0001-\u0003]?/)[0]} expansion`;
  }
  if (/\{[^{}]*(?:,|\.\.)[^{}]*\}/.test(shape)) return 'a brace expansion';
  if (/^~[^/]/.test(shape)) return 'a ~user path';
  if (value !== '[' && /[*?[]/.test(shape)) {
    const first = shape.replace(new RegExp(`^${BOUNDARY}+`), '')[0] ?? '';
    if (value.startsWith('-') || '*?['.includes(first)) return 'a glob that starts its word, which could expand to an option';
  }
  return null;
};
// A path the hook can resolve as the shell will: no expansion and no glob.
const literal = ({ shape }) => !/[$*?[{~]/.test(shape);

// Checks the options of a command against its spec: `flags`, the short
// letters with no value; `takes`, the short letters with a value (the rest
// of the cluster, or the next word); `long`, the exact long options with no
// value; `values`, those with a value (--x=v or --x v); `optional`, those
// with or without =v; `pairs`, those with two values (jq --arg name value);
// `digits`, -<n> as a count. Returns { problem } with the option that is not
// listed, or { positional }.
const options = (args, spec) => {
  const positional = [];
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at];
    if (arg === '--') {
      positional.push(...args.slice(at + 1));
      break;
    }
    if (arg === '-' || !arg.startsWith('-')) {
      positional.push(arg);
      continue;
    }
    if (arg.startsWith('--')) {
      const name = arg.split('=')[0];
      const withValue = arg.includes('=');
      if (spec.optional?.includes(name) || (spec.long?.includes(name) && !withValue)) continue;
      if (spec.values?.includes(name)) {
        if (!withValue) at += 1;
        continue;
      }
      if (spec.pairs?.includes(name) && !withValue) {
        at += 2;
        continue;
      }
      return { problem: name };
    }
    if (spec.digits && /^-\d+$/.test(arg)) continue;
    for (let letter = 1; letter < arg.length; letter += 1) {
      const c = arg[letter];
      if (spec.takes?.includes(c)) {
        if (letter === arg.length - 1) at += 1;
        break;
      }
      if (!spec.flags?.includes(c)) return { problem: `-${c}` };
    }
  }
  return { positional };
};
const words = (text) => text.split(' ').filter(Boolean);

// The options of a read, by tool. Anything else blocks.
const DIFF_LONG = words('--numstat --shortstat --name-only --name-status --summary --patch --no-patch --raw --no-color --no-ext-diff --no-renames --full-index --minimal --patience --histogram --ignore-all-space --ignore-space-change --ignore-blank-lines --function-context --exit-code --quiet --check --color-words --no-prefix --text --cached --staged --merge-base --no-index --compact-summary --find-copies');
const DIFF_OPTIONAL = words('--stat --color --word-diff --find-renames --relative --abbrev --dirstat');
const DIFF_VALUES = words('--unified --diff-filter');
const LOG_LONG = words('--oneline --graph --decorate --no-decorate --all --branches --tags --remotes --reverse --first-parent --no-merges --merges --follow --abbrev-commit --full-history --left-right --topo-order --date-order --source --boundary');
const LOG_VALUES = words('--format --max-count --skip --since --after --until --before --author --committer --grep --date');
const GIT = {
  diff: { flags: 'pswbWRzMC', takes: 'U', long: DIFF_LONG, optional: DIFF_OPTIONAL, values: DIFF_VALUES },
  log: { flags: 'pswbWziMC', takes: 'nSGLU', long: [...DIFF_LONG, ...LOG_LONG], optional: [...DIFF_OPTIONAL, '--pretty'], values: [...DIFF_VALUES, ...LOG_VALUES], digits: true },
  show: { flags: 'pswbWzMC', takes: 'U', long: [...DIFF_LONG, '--oneline', '--abbrev-commit'], optional: [...DIFF_OPTIONAL, '--pretty'], values: [...DIFF_VALUES, '--format'] },
  blame: { flags: 'wselctfnpbMC', takes: 'L', long: words('--porcelain --line-porcelain --show-name --show-number --root --show-stats') },
  status: { flags: 'sbz', long: words('--short --branch --long --ignored --show-stash --ahead-behind --no-ahead-behind --renames --no-renames'), optional: words('--porcelain --untracked-files') },
  'ls-files': { flags: 'cdmoiskutvz', long: words('--cached --deleted --modified --others --ignored --stage --unmerged --killed --directory --no-empty-directory --exclude-standard --error-unmatch --full-name --eol --deduplicate'), values: words('--exclude --exclude-from'), optional: ['--abbrev'] },
  'rev-parse': { flags: 'q', long: words('--show-toplevel --show-prefix --show-cdup --git-dir --absolute-git-dir --git-common-dir --is-inside-work-tree --is-inside-git-dir --is-bare-repository --verify --quiet --symbolic --symbolic-full-name --all --branches --tags'), optional: words('--short --abbrev-ref'), values: words('--path-format') },
  'merge-base': { long: words('--all --is-ancestor --octopus --independent --fork-point') },
  'ls-tree': { flags: 'rtdlz', long: words('--name-only --name-status --object-only --full-name --full-tree --long'), optional: ['--abbrev'] },
  'rev-list': { takes: 'n', long: words('--count --all --reverse --first-parent --no-merges --merges --left-right --topo-order --branches --tags --boundary'), values: words('--max-count --skip --since --until --after --before --author --grep'), digits: true },
  'cat-file': { flags: 'ptse' },
  // Only these, so that no value word can pass for list mode: a name
  // creates a branch unless --list or --contains lists them.
  branch: { flags: 'ar', long: words('--show-current --list'), values: ['--contains'], check: (positional, args) => (positional.length && !args.some((arg) => arg === '--list' || arg.startsWith('--contains')) ? 'a branch name, which creates a branch' : null) },
  grep: { flags: 'nlLiwvEFGPchHIoqzaWp', takes: 'efABCm', long: words('--cached --untracked --no-index --ignore-case --word-regexp --invert-match --extended-regexp --fixed-strings --basic-regexp --perl-regexp --line-number --column --files-with-matches --name-only --files-without-match --count --heading --break --only-matching --full-name --all-match --and --or --not'), values: words('--max-depth --context --after-context --before-context --max-count') },
};
const SPECS = {
  rg: { flags: 'isSwvnNlcFxuUHILoqaP0.', takes: 'egtTABCmMdr', long: words('--ignore-case --smart-case --case-sensitive --fixed-strings --word-regexp --invert-match --line-number --no-line-number --files --files-with-matches --files-without-match --count --count-matches --hidden --no-ignore --no-ignore-vcs --follow --null --quiet --column --trim --no-messages --multiline --multiline-dotall --only-matching --json --no-heading --heading --with-filename --no-filename --vimgrep --pcre2 --line-regexp --unrestricted --text --stats'), values: words('--regexp --glob --iglob --type --type-not --type-add --max-count --context --after-context --before-context --max-depth --max-columns --sort --sortr --max-filesize --color --replace') },
  grep: { flags: 'rRnilLcwvEFGPhHoqsxIza', takes: 'efABCm', long: words('--recursive --line-number --ignore-case --files-with-matches --files-without-match --count --word-regexp --invert-match --extended-regexp --fixed-strings --basic-regexp --only-matching --quiet --silent --no-messages --line-regexp --with-filename --no-filename --null --text --perl-regexp'), values: words('--include --exclude --exclude-dir --regexp --max-count --context --after-context --before-context'), optional: words('--color --colour') },
  ls: { flags: 'aAlhR1trSdFispncuL', long: words('--all --almost-all --recursive --human-readable --directory --classify --reverse') },
  cat: { flags: 'nbsvetAETu' },
  head: { flags: 'qv', takes: 'nc', digits: true },
  tail: { flags: 'qvr', takes: 'nc', digits: true },
  wc: { flags: 'lwcmL', long: words('--lines --words --bytes --chars') },
  cut: { flags: 'sn', takes: 'dfcb', long: words('--complement --only-delimited'), values: words('--delimiter --fields --characters --bytes') },
  tr: { flags: 'dscC' },
  nl: { flags: 'p', takes: 'bnwsvi' },
  comm: { flags: '123i' },
  diff: { flags: 'uNrqwbBias', takes: 'U', long: words('--brief --recursive --new-file --ignore-all-space --ignore-space-change --ignore-blank-lines --ignore-case --text --report-identical-files'), optional: ['--unified'] },
  basename: { flags: 'az', takes: 's' },
  dirname: { flags: 'z' },
  realpath: { flags: 'emsqz', values: words('--relative-to --relative-base') },
  jq: { flags: 'rcnseSjRMCa', long: words('--raw-output --compact-output --null-input --slurp --exit-status --sort-keys --join-output --raw-input --monochrome-output --tab --ascii-output'), values: ['--indent'], pairs: words('--arg --argjson') },
  sort: { flags: 'rnufbhVscCgMdizR', takes: 'kt', long: words('--reverse --numeric-sort --unique --ignore-case --ignore-leading-blanks --human-numeric-sort --version-sort --stable --check --general-numeric-sort --month-sort --dictionary-order --ignore-nonprinting --zero-terminated --random-sort'), values: words('--key --field-separator') },
  uniq: { flags: 'cduiz', takes: 'fsw', long: words('--count --repeated --unique --ignore-case'), values: words('--skip-fields --skip-chars --check-chars'), check: (positional) => (positional.length > 1 ? 'a second file, which uniq writes' : null) },
  pwd: { flags: 'LP' },
};
// find: its paths, then an expression of these tests and operators only.
const FIND_FLAGS = words('-print -print0 -prune -empty -depth -o -or -a -and -not ! ( ) -true -false -follow');
const FIND_VALUES = words('-name -iname -path -ipath -wholename -type -maxdepth -mindepth -newer -mtime -mmin -size -perm -regex -iregex -user -group -links');

const realOrNull = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
};
const gitDirs = new Map();
const gitDir = (folder) => {
  if (!gitDirs.has(folder)) {
    let dir = null;
    try {
      const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
      dir = realOrNull(execFileSync('git', ['rev-parse', '--absolute-git-dir'], { cwd: folder, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
    } catch {
      dir = null;
    }
    gitDirs.set(folder, dir);
  }
  return gitDirs.get(folder);
};

// A placeholder of a prose command, such as <name> in
// `node --test src/<name>.test.mjs`: one word part, any name.
const HOLE = '\u0004';
// The Verification commands of a CLAUDE.md: its first fenced bash block, as
// verification-commands.mjs reads it (claude-md.mjs). A section with no
// such block lists them in prose, as "- Test: `node --test`": then its
// inline code spans count.
export const verificationOf = (text) => {
  const block = blockCommands(text);
  if (block.length) return block;
  const spans = [];
  let inSection = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^#{1,2} /.test(line)) inSection = line.replace(/\s+$/, '') === '## Verification';
    else if (inSection) for (const [, span] of line.matchAll(/`([^`]+)`/g)) spans.push(span.trim());
  }
  return spans;
};
// The words of a command line, with each <placeholder> as HOLE.
const lineWords = (line) => commandsOf(line.replace(/<[^<>\s]+>/g, HOLE));
const isTestLine = (line) => lineWords(line).some((command) => command.some((word) => TEST_WORD.test(word)));
// Whether the words after -- are the line's own: word for word, a HOLE
// standing for one name (no / and not ..).
const sameWords = (line, command) =>
  line.length === command.length &&
  line.every((word, at) => {
    if (!word.includes(HOLE)) return word === command[at];
    const pattern = word.split(HOLE).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(?!\\.\\.)[\\w.-]+');
    return new RegExp(`^${pattern}$`).test(command[at]);
  });

// The test lines of the CLAUDE.md that owns `source` (an absolute path),
// read from `base`: the nearest one above it that exists there, so that a
// CLAUDE.md that the change adds or edits owns nothing.
const testLines = (repo, base, source) => {
  const rel = relative(repo, dirname(source));
  if (rel.startsWith('..') || isAbsolute(rel) || typeof base !== 'string' || base.startsWith('-')) return [];
  const parts = rel ? rel.split(sep) : [];
  for (let depth = parts.length; depth >= 0; depth -= 1) {
    const path = [...parts.slice(0, depth), 'CLAUDE.md'].join('/');
    let text;
    try {
      text = execFileSync('git', ['cat-file', 'blob', `${base}:${path}`], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      continue;
    }
    return verificationOf(text).filter(isTestLine);
  }
  return [];
};

const proveTestProblem = (args, ctx) => {
  const { caller } = ctx;
  const dashes = args.indexOf('--');
  const command = dashes === -1 ? [] : args.slice(dashes + 1);
  const [source] = args;
  let request = null;
  try {
    request = caller.folder ? JSON.parse(readFileSync(join(caller.folder, 'request.json'), 'utf8')) : null;
  } catch {
    request = null;
  }
  if (!request) return 'prove-test.mjs runs only from your own step folder, whose request.json gives may-run-tests.';
  if (request.params?.['may-run-tests'] !== true)
    return 'may-run-tests is not true in your request, so you run no test: judge by reading, and start your reason with `prove-test: not run (may-run-tests is not true)`.';
  if (!source || !command.length) return 'prove-test.mjs takes <source> <mutant> -- <test command>.';
  // prove-test.mjs reads <source> from the folder it runs in.
  const lines = testLines(caller.repo, request.base, resolve(caller.cwd, source));
  const matches = lines.some((line) => {
    const parsed = lineWords(line);
    if (parsed.length === 1 && sameWords(parsed[0], command)) return true;
    return command.length === 3 && command[0] === 'sh' && command[1] === '-c' && command[2] === line.trim();
  });
  if (matches) return null;
  const forms = lines.map((line) => (lineWords(line).length === 1 ? `\`${line}\`` : `\`sh -c '${line}'\``));
  return lines.length
    ? `the test command after -- must be a test line of the CLAUDE.md that owns ${source} at ${request.base}, as it is (or as one sh -c '<line>' word): ${forms.join(' or ')}.`
    : `the CLAUDE.md that owns ${source} at ${request.base} gives no test line, so prove-test.mjs cannot run: judge by reading.`;
};

const nodeProblem = (args, ctx) => {
  const [script, ...rest] = args;
  if (!script || script.startsWith('-')) return 'node runs only a script of the kit, with no option.';
  const own = ctx.caller.plugin === 'mochi' ? ROOT : '\0';
  const path = script.replace(/^\$\{CLAUDE_PLUGIN_ROOT\}|^\$CLAUDE_PLUGIN_ROOT(?![\w])/, own);
  if (path.includes('$') || path.includes('\0')) return `node runs only a script of the mochi plugin by its path, and ${script} is not one.`;
  const real = realOrNull(resolve(ctx.caller.cwd, path));
  if (real && READ_SCRIPTS.includes(real)) return null;
  if (real === PROVE_TEST) return proveTestProblem(rest, ctx);
  return `node runs only the kit's read scripts (${READ_SCRIPTS.map((file) => file.split('/').pop()).join(', ')}) and prove-test.mjs, and ${script} is not one of them.`;
};

const gitProblem = (args, ctx) => {
  let folders = ctx.folders;
  let at = 0;
  for (; at < args.length && args[at].startsWith('-'); at += 1) {
    if (args[at] === '--no-pager') continue;
    if (args[at] !== '-C') return `\`git ${args[at]}\` is not an option of a read.`;
    const target = args[at + 1];
    if (!target || target.includes('$')) return 'git -C takes a literal folder.';
    folders = folders.map((folder) => resolve(folder, target));
    if (folders.some((folder) => !existsSync(folder))) return `git -C ${target} names no folder.`;
    at += 1;
  }
  const [sub, ...rest] = args.slice(at);
  const spec = GIT[sub];
  if (!spec) return `\`git ${sub ?? ''}\` is not a read the hook knows (it reads with diff, log, show, blame, status, ls-files, rev-parse, merge-base, ls-tree, rev-list, cat-file -p/-t/-s and grep).`;
  const { problem, positional } = options(rest, spec);
  if (problem) return `\`git ${sub} ${problem}\` is not an option of a read.`;
  const refused = spec.check?.(positional, rest);
  if (refused) return `\`git ${sub}\` with ${refused}.`;
  const own = ctx.caller.repo && gitDir(ctx.caller.repo);
  if (!own) return `your shell's folder ${ctx.caller.cwd} is outside the project's repository. cd back into the project first.`;
  // A folder in no repository has no repository config to run; one in
  // another repository (a bare one that a change planted) has.
  const other = folders.find((folder) => {
    const dir = gitDir(folder);
    return dir !== null && dir !== own;
  });
  if (other) return `git would run in ${other}, which is another repository than the project's. Run git from the project folder.`;
  return null;
};

const findProblem = (args) => {
  let at = 0;
  while (['-H', '-L', '-P'].includes(args[at])) at += 1;
  while (at < args.length && !args[at].startsWith('-') && !['!', '(', ')'].includes(args[at])) at += 1;
  for (; at < args.length; at += 1) {
    const arg = args[at];
    if (FIND_VALUES.includes(arg)) at += 1;
    else if (!FIND_FLAGS.includes(arg)) return `\`find ${arg}\` is not a test of a read (no -exec, -delete or -fprint).`;
  }
  return null;
};

const TOOLS = {
  git: gitProblem,
  node: nodeProblem,
  find: findProblem,
  sed: (args) => (args.length === 3 && args[0] === '-n' && /^\d+(,\d+)?p$/.test(args[1]) && !args[2].startsWith('-') ? null : "sed runs only as `sed -n '<N>,<M>p' <file>`; or use the Read tool with an offset."),
  cd: (args) => (args.length === 1 && !args[0].startsWith('-') && !args[0].includes('$') ? null : 'cd takes one literal folder.'),
  printf: (args) => (args[0]?.startsWith('-v') ? '`printf -v` sets a variable.' : null),
  tee: () => "tee writes files: write in your step folder with a quoted heredoc, cat > <step folder>/<file> <<'EOF'.",
  echo: () => null,
  test: () => null,
  '[': () => null,
  true: () => null,
  ...Object.fromEntries(
    Object.entries(SPECS).map(([tool, spec]) => [
      tool,
      (args) => {
        const { problem, positional } = options(args, spec);
        if (problem) return `\`${tool} ${problem}\` is not an option of a read.`;
        return spec.check?.(positional) ?? null;
      },
    ]),
  ),
};

const SYNTAX =
  'Run each command on its own, with literal paths and quoted patterns: no $( ), backticks, variables other than $TMPDIR, $HOME and $CLAUDE_PLUGIN_ROOT, brace expansion, unquoted heredocs or assignments.';
const GLOB = "Quote the pattern (--include='*.ts', -name '*.ts'), or start the path with ./ (cat ./*.md).";
const PROJECT =
  "Run no command of the project: your coordinator gives you the output of the project's commands that you need (`gate`, `dead-code`), and a verifier whose request has may-run-tests runs the tests only through prove-test.mjs. Read with git diff, log or show, cat, grep or rg, or with the Read and Grep tools.";
const LOOP = 'Loops, xargs and read are blocked: give rg several patterns (rg -e a -e b <paths>), or use the Grep tool.';

export const bashProblem = (caller, text, { who, writeProblem }) => {
  const blocked = (why, instead = '') => `mochi: ${who} is read-only, so this command is blocked: ${why}${instead ? ` ${instead}` : ''}`;
  const { commands, problems } = parseCommands(text);
  if (problems.length) return blocked(`${problems[0]}.`, SYNTAX);
  // The words of each command after its keywords (if, then, !), without
  // the word after <<<, which is data.
  const kept = commands.map(({ words: list }) => {
    const data = list.filter(({ hereString }) => !hereString);
    const first = data.findIndex(({ value }) => !KEYWORDS.has(value));
    return first === -1 ? [] : data.slice(first);
  });
  const named = kept.map((list) => list.map(({ value }) => value));
  // A folder that cd or git -C goes to is literal, so that the folders the
  // hook checks are the ones the shell goes to: a glob, ~ or $ there could
  // reach a planted repository whose config git runs.
  for (const list of kept) {
    const name = list[0]?.value;
    const targets = name === 'cd' ? list.slice(1, 2) : name === 'git' ? list.filter((word, at) => list[at - 1]?.value === '-C') : [];
    const loose = targets.find((target) => !literal(target));
    if (loose) return blocked(`${name === 'cd' ? 'cd' : 'git -C'} takes one literal folder, and ${loose.value} is not one (no glob, ~ or $).`);
  }
  const hasCd = named.some(([name]) => name === 'cd');
  // The folders the line can run in: the cwd, and each cd target from each.
  let folders = [caller.cwd];
  for (const [name, target] of named) {
    if (name !== 'cd' || !target || target.includes('$')) continue;
    folders = isAbsolute(target) ? [...folders, target] : [...folders, ...folders.map((folder) => resolve(folder, target))];
  }
  const ctx = { caller, folders };
  for (const [index, command] of commands.entries()) {
    const unquoted = command.heredocs.find(({ quoted }) => !quoted);
    if (unquoted) return blocked(`the heredoc <<${unquoted.delimiter} is not quoted, so the shell expands its body.`, `Quote it: <<'${unquoted.delimiter}'.`);
    for (const word of [...command.words, ...command.redirects.map(({ target }) => target).filter(Boolean)]) {
      const problem = wordProblem(word);
      if (problem) return blocked(`it has ${problem}, which the hook cannot check.`, problem.startsWith('a glob') ? GLOB : SYNTAX);
    }
    for (const { op, target, copy } of command.redirects) {
      if (copy) continue;
      if (!target) return blocked('it has a redirection with no target, such as <( ) or >( ).', SYNTAX);
      if (target.value === '/dev/null' || !/>/.test(op)) continue;
      if (!literal(target)) return blocked(`the redirection target ${target.value} is not a literal path.`, SYNTAX);
      if (!isAbsolute(target.value) && hasCd) return blocked(`${target.value} is relative on a line with cd, which may not move the shell.`, 'Give the target as an absolute path.');
      const problem = writeProblem(target.value);
      if (problem) return problem;
    }
    if (!named[index].length) continue;
    const [name, ...args] = named[index];
    if (/^[A-Za-z_]\w*=/.test(name)) return blocked(`${name.split('=')[0]}= assigns a variable.`, SYNTAX);
    if (args.length === 0 && CLOSERS.has(name)) continue;
    if (LOOPS.has(name)) return blocked(`\`${name}\` runs commands that the hook cannot see.`, LOOP);
    const tool = TOOLS[name];
    if (!tool) return blocked(`\`${name}\` is not a read command.`, PROJECT);
    const problem = tool(args, ctx);
    if (problem) return blocked(problem, /is not an option of a read/.test(problem) ? 'Use the plain read options, or the Read and Grep tools.' : '');
  }
  return null;
};

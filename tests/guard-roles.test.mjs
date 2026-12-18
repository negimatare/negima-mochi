// The read-only hook (guard-roles.mjs), run as Claude Code runs it: each
// blocked call has a twin that goes through, so a hook that blocks
// everything fails too.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, tempDir } from './eval-fixture.mjs';
import { PLUGINS, agent, forkMessage, repo, step } from './role-fixture.mjs';
import { plant } from './registry-fixture.mjs';
import { registryDir } from '../plugins/mochi/scripts/registry.mjs';

const HOOK = fileURLToPath(new URL('../plugins/mochi/scripts/guard-roles.mjs', import.meta.url));

const run = (input) => {
  const result = spawnSync(process.execPath, [HOOK], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env: ENV });
  return { status: result.status, reason: result.stderr };
};
const passes = (input, why) => assert.deepEqual(run(input), { status: 0, reason: '' }, why);
const blocks = (input, pattern, why) => {
  const { status, reason } = run(input);
  assert.equal(status, 2, why ?? JSON.stringify(input.tool_input));
  if (pattern) assert.match(reason, pattern, why);
  return reason;
};
const write = (input, file_path, tool = 'Write') => ({ ...input, tool_name: tool, tool_input: tool === 'NotebookEdit' ? { notebook_path: file_path, new_source: 'x' } : { file_path, content: 'x' } });
const bash = (input, command) => ({ ...input, tool_name: 'Bash', tool_input: { command } });

const DIR = repo();
const FINDER = step(DIR, 'finder');
const OTHER_FINDER = step(DIR, 'finder');
const finder = agent(DIR, 'mochi:finder', FINDER);

test('a read-only role writes inside its own step folder, with every file tool', () => {
  for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
    passes(write(finder, join(FINDER, 'result.json'), tool), `${tool} in the folder`);
    blocks(write(finder, join(DIR, 'src/cart.ts'), tool), /outside your step folder.*Write only inside your step folder/, `${tool} in src/`);
  }
  passes(write({ ...finder, cwd: FINDER }, 'notes.md'), 'a path relative to the folder');
});

test('a write that leaves the folder by a path trick is blocked', () => {
  passes(write(finder, join(FINDER, 'sub/out.json')), 'the twin: a new file in a new subfolder');
  blocks(write(finder, `${FINDER}/sub/../../${OTHER_FINDER.split('/').pop()}/result.json`), /not a plain path/, 'a .. segment');
  blocks(write(finder, join(OTHER_FINDER, 'result.json')), /outside your step folder/, "a sibling finder's folder");
  const away = tempDir('roles-away-');
  symlinkSync(away, join(FINDER, 'link'));
  blocks(write(finder, join(FINDER, 'link/x.json')), /outside your step folder/, 'a link out of the folder');
  blocks(write(finder, join(FINDER, '-delete')), /starts with -/, 'a name that starts with -');
  blocks(write(finder, FINDER), /outside/, 'the folder itself');
});

test("a read-only role never writes its request.json, also by a case variant", () => {
  blocks(write(finder, join(FINDER, 'request.json')), /request\.json is your coordinator/);
  // On a disk that folds case (macOS), Request.json is the same file as
  // request.json, and a check by name would let a role rewrite its request
  // (for example to say may-run-tests: true). The hook compares device and
  // inode, so the variant is blocked there; on Linux it is another file.
  const folds = existsSync(join(FINDER, 'REQUEST.JSON'));
  if (folds) blocks(write(finder, join(FINDER, 'Request.json')), /request\.json is your coordinator/, 'the same file on this disk');
  else passes(write(finder, join(FINDER, 'Request.json')), 'another file on a disk that keeps case');
  const linked = join(FINDER, 'alias.json');
  symlinkSync(join(FINDER, 'request.json'), linked);
  blocks(write(finder, linked), /request\.json/, 'a link to it');
});

test('an agent with no step folder writes no file', () => {
  const barRaiser = agent(DIR, 'mochi:05-032-mendicant-bias', 'Challenge .mochi/plans/x.md');
  blocks(write(barRaiser, join(DIR, '.mochi/plans/x.md')), /no step folder.*Put what you found in your reply/);
  blocks(write(barRaiser, join(FINDER, 'result.json')), /no step folder/, "even into a finder's folder");
});

test('the forked pr-writer writes only in its folder', () => {
  const folder = step(DIR, 'pr-writer');
  const writer = agent(DIR, 'general-purpose', forkMessage('pr-writer', folder));
  passes(write(writer, join(folder, 'body.md')));
  blocks(write(writer, join(DIR, 'README.md')), /the pr-writer role is read-only/);
});

test('with no transcript, a read-only role writes in one open folder of one run', () => {
  const dir = repo();
  const first = step(dir, 'finder', 'r1');
  const later = step(dir, 'verifier', 'r2');
  const done = step(dir, 'finder', 'r1');
  writeFileSync(join(done, 'result.json'), '{}');
  const lost = agent(dir, 'mochi:finder', null);
  blocks(write(lost, join(dir, 'src/cart.ts')), /outside/, 'the project');
  blocks(write(lost, join(done, 'notes.md')), /outside/, 'a folder that already has its result');
  passes(write(lost, join(first, 'result.json')), 'an open folder');
  assert.equal(readFileSync(join(dir, '.mochi/agents', lost.agent_id), 'utf8'), 'r1\n', 'the write binds it to run r1');
  blocks(write(lost, join(later, 'result.json')), /another run/, 'an open folder of another run');
  blocks(write(lost, join(first, 'request.json')), /request\.json/, 'its request.json');
});

test('the main session, the write roles and other agents are not held', () => {
  const src = join(DIR, 'src/cart.ts');
  passes(write({ cwd: DIR, session_id: 's' }, src), 'the main session');
  passes(write(agent(DIR, 'mochi:builder', step(DIR, 'builder')), src), 'the builder');
  passes(write(agent(DIR, 'general-purpose', forkMessage('committer', step(DIR, 'committer'))), src), 'the forked committer');
  passes(write(agent(DIR, 'shop:helper', 'x'), src), 'an agent of another plugin');
  passes('not json', 'input that is not a hook');
  blocks(write(finder, src), /outside your step folder/, 'the twin: the read-only finder, on the same file');
});

test('no agent answers a finding as the user', () => {
  const builder = agent(DIR, 'mochi:builder', step(DIR, 'builder'));
  const answer = 'node /kit/skills/review/scripts/findings-file.mjs answer R1-1 --id x --verdict wrong --reason "it holds"';
  passes(bash(builder, answer), 'the twin: no --by, which is the builder');
  passes(bash(builder, `${answer} --by builder`));
  passes(bash(builder, `${answer} --by "builder"`), 'a quoted builder');
  passes(bash(builder, `${answer} --by=builder`), '--by=builder');
  passes(bash(builder, `${answer} --by builder; node /kit/skills/review/scripts/findings-file.mjs render --id x`), 'a --by builder before a ;');
  passes(bash(finder, "rg -n -e '--by user' /kit/skills/review/scripts/findings-file.mjs"), 'a grep for it');
  for (const command of [
    `${answer} --by user`,
    `${answer} --by=user`,
    `${answer} --by $WHO`,
    "node /kit/skills/review/scripts/findings-fil\\e.mjs answer R1-1 --verdict wrong --reason x --b''y us''er",
    `sh -c '${answer.replaceAll('"', '')} --by user'`,
    `sh -c "node /kit/findings-file.mjs answer R1 --verdict wrong --reason x --b''y user"`,
    'F=/kit/skills/review/scripts/findings-file.mjs; node $F answer R1 --verdict wrong --reason x --by user',
    'node "$(echo /kit/findings-file.mjs)" answer R1 --verdict wrong --reason x --by user',
    "bash <<'EOF'\nnode /kit/skills/review/scripts/findings-file.mjs answer R1 --verdict wrong --reason x --by user\nEOF",
    "sh -s <<'EOF'\nnode /kit/findings-file.mjs answer R1 --verdict wrong --reason x --by user\nEOF",
    'F=/kit/skills/review/scripts/findings-file.mjs; timeout 60 node $F answer R1 --verdict wrong --reason x --by user',
  ])
    blocks(bash(builder, command), /Only the main session records the user's answer/, command);
  blocks(bash(agent(DIR, 'general-purpose', forkMessage('committer', step(DIR, 'committer'))), `${answer} --by user`), /Only the main session/, 'a fork');
  blocks(bash(agent(DIR, 'shop:helper', 'x'), `${answer} --by user`), /Only the main session/, 'an agent of another plugin');
  passes(bash({ cwd: DIR, session_id: 's' }, `${answer} --by user`), 'the main session records the answer');
});

test('a hostile .mochi/ binds nothing, so a read-only role writes nothing', () => {
  const dir = repo();
  const folder = step(dir, 'finder');
  mkdirSync(join(dir, '.mochi/agents'), { recursive: true });
  passes(write(agent(dir, 'mochi:finder', folder), join(folder, 'result.json')), 'the twin: the kit own .mochi/');
  writeFileSync(join(dir, '.mochi/.gitignore'), '');
  spawnSync('git', ['add', '.mochi'], { cwd: dir, env: ENV });
  blocks(write(agent(dir, 'mochi:finder', folder), join(folder, 'result.json')), /no step folder/);
});

// Bash for a read-only role: reads go through, the rest is blocked with a
// reason. The breaks are the bar-raiser's, each next to a read that passes.
const shopRepo = () => {
  const dir = repo('roles-bash-');
  writeFileSync(join(dir, 'CLAUDE.md'), '# Shop\n\n## Verification\n\n```bash\nnpm run typecheck\nnode --test\n```\n');
  writeFileSync(join(dir, 'in.txt'), 'b\na\n');
  spawnSync('bash', ['-c', 'git add -A && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m claude && git init -q --bare planted/evil'], { cwd: dir, env: ENV });
  return dir;
};
const SHOP = shopRepo();
const STEP = step(SHOP, 'finder');
const reader = agent(SHOP, 'mochi:finder', STEP);
const reads = (commands) => {
  for (const command of commands) passes(bash(reader, command), command);
};
const refuses = (commands, pattern) => {
  for (const command of commands) blocks(bash(reader, command), pattern, command);
};

test('the reads a role makes go through', () => {
  reads([
    'git diff main...HEAD -- src',
    'git diff --stat --name-only HEAD',
    'git log -S total --oneline -3 2>/dev/null',
    'git log --format=%h -n 5 -- src/cart.ts',
    'git show HEAD:src/cart.ts',
    'git blame -L 1,2 src/cart.ts',
    'git status --porcelain',
    'git ls-files -z src',
    'git rev-parse --show-toplevel',
    'git merge-base main HEAD',
    'git ls-tree -r HEAD',
    'git rev-list --count HEAD',
    'git cat-file -p HEAD',
    'git grep -n total -- src',
    'git --no-pager -C src log -1',
    'cd src && git log -1',
    'rg -n total src | head -20',
    "rg -e total -e cart --glob '*.ts' src",
    'grep -rn "total" src',
    'ls -la src',
    'cat src/cart.ts | wc -l',
    'head -20 src/cart.ts && tail -n 5 src/cart.ts',
    "cut -d: -f1 in.txt | tr a-z A-Z | nl",
    'comm -12 in.txt in.txt',
    'diff -u in.txt src/cart.ts',
    'basename src/cart.ts; dirname src/cart.ts; realpath src',
    'test -f src/cart.ts && [ -d src ] && true',
    'pwd && echo done && printf "%s\\n" x',
    `jq -r '.role' ${STEP}/request.json`,
    'sort -rn in.txt',
    'uniq -c in.txt',
    "sed -n '1,20p' src/cart.ts",
    "find src -name '*.ts' -type f",
    'find ./src -maxdepth 1 -print',
    'cat "$TMPDIR/refactor-x.files"',
    'cat $HOME/.gitconfig 2>/dev/null; echo $?',
    `cat > ${STEP}/result.json <<'JSON'\n{"status": "DONE", "note": "$(not run)"}\nJSON`,
    `echo '{}' >> ${STEP}/notes.json`,
    `cd src && echo x > ${STEP}/a.js`,
    'if [ -f src/cart.ts ]; then cat src/cart.ts; else echo none; fi',
    '{ cat in.txt; }',
    'cat src/*.ts',
    `node $CLAUDE_PLUGIN_ROOT/scripts/role-result-check.mjs ${STEP}`,
    `node \${CLAUDE_PLUGIN_ROOT}/scripts/message-lint.mjs --title ${STEP}/title.txt`,
    'cat "${TMPDIR}/review-r1-src.diff" "${HOME}/x" "${CLAUDE_PLUGIN_ROOT}/principles/core.md"',
    `node "\${CLAUDE_PLUGIN_ROOT}"/scripts/role-result-check.mjs ${STEP}`,
    `node "\${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs" ${STEP}`,
    'git diff -M main...HEAD && git diff --stat=200 main...HEAD',
    'git blame -C -M src/cart.ts',
    'git grep -W total && git grep -p total',
    "git branch --show-current && git branch -a && git branch --list 'feat/*'",
    "rg --color=never -n total src && grep --color=never -n total src/cart.ts",
    "grep -P '\\d+' src/cart.ts && rg -r X total src",
    `jq --arg f x '.params' ${STEP}/request.json`,
    'cd src && git -C .. log -1',
  ]);
  refuses(['npm run typecheck'], /`npm` is not a read command/);
});

test('the read options that the allowlist adds keep their write and exec twins blocked', () => {
  refuses(['git branch new-x', 'git branch -d main', 'git branch -m x'], /creates a branch|is not an option of a read/);
  refuses(['git branch --format -l new-y', 'git branch --sort=refname --format -l new-z', 'git branch -l new-x'], /is not an option of a read/);
  refuses(["rg --pre sh total src", "grep --colour=never --output=x total in.txt"], /is not an option of a read/);
  refuses([`tee ${STEP}/result.json <<'EOF'\n{}\nEOF`], /tee writes files.*cat > <step folder>/);
});

test('a project command, a write command or a shell that runs another is blocked', () => {
  refuses(['npm run typecheck', 'npx tsc', 'rm -rf .eval', 'mv a b', 'cp a b', 'touch x', 'mkdir x', 'awk \'{ print }\' in.txt', 'env ls', 'bash scripts/test.sh'], /not a read command.*Run no command of the project/);
  refuses(['sh -c "ls"', 'bash -c ls', 'eval ls', 'exec ls', 'source x', '. x'], /not a read command/);
  refuses(['xargs rm < in.txt', 'for f in a; do cat $f; done', 'while read line; do echo; done < in.txt', 'read x'], /Loops, xargs and read are blocked/);
  refuses(['git commit -m x', 'git checkout main', 'git stash', 'git push', 'git config x y', 'git apply x', 'git -c core.pager=sh log', 'git --git-dir=x log', 'git cat-file --batch'], /git/);
  refuses(['git diff --output=x', 'git diff --output x', 'git log --ext-diff', 'git rev-list --output=/tmp/x -1 HEAD', 'git log --outp=x'], /is not an option of a read/);
  refuses(['GIT_EXTERNAL_DIFF=x git diff', 'X=1', 'X=1 ls'], /assigns a variable|expansion/);
  refuses(['node -e "1"', 'node src/x.js', 'node --require x scripts/a.mjs'], /node runs only/);
});

test("the bar-raiser's breaks of the word checks are blocked", () => {
  reads(['find src -name x -print', 'echo -n done']);
  refuses(['find src {-delete,-print}', 'echo -delete >/dev/null; find src $_', "find src $'\\x2ddelete'", 'cat $[y]', 'cat $((1+1))', 'cat $(echo a)', 'cat `echo a`', 'echo ${x@P}', 'cat ~root/x', 'cat $TMP""DIR/x'], /which the hook cannot check/);
  refuses(["for y in 'a[$''(touch /tmp/p)]'; do cat $[y]; done"], /a \$\[ \] expansion|Loops/);
  refuses(['find src -de*', 'find src *delete', 'rg *sh src', 'ls ?x'], /a glob that starts its word.*start the path with \.\//);
  refuses([`echo > ${STEP}/-delete`], /starts with -/);
  refuses([`cd ${STEP} && echo > -delete && find src -de*`], /a glob that starts its word|starts with -|relative on a line with cd/);
  refuses(['cat <<JSON\n$(rm x)\nJSON', 'cat <<J\nx\nJ'], /is not quoted/);
  refuses(['cat <(git diff)', 'git diff > >(cat)'], /no target/);
  refuses(["cat 'open"], /a quote is not closed/);
});

test("the bar-raiser's breaks of the tool options are blocked", () => {
  reads(['git grep -lh total -- src', 'rg -l total src', 'sort -r in.txt', 'git rev-list -1 HEAD']);
  refuses(['git grep -lOsh touch -- evil.sh', 'git grep --open-files-in=sh -l touch', 'git grep --open-files-in-pager=sh x'], /is not an option of a read/);
  refuses(["rg --hostname-bin=./hn.sh --hyperlink-format='file://{host}{path}' b in.txt", 'rg --pre=sh x', 'rg --pre sh x', 'rg -z x'], /is not an option of a read/);
  refuses(['sort --outp=/tmp/sorted.txt in.txt', 'sort -ro/tmp/sorted2.txt in.txt', 'sort -o x in.txt', 'sort -T /tmp in.txt', 'sort --compress-prog=sh in.txt', 'sort --output=x in.txt'], /is not an option of a read/);
  refuses(['uniq in.txt out.txt'], /a second file/);
  refuses(["sed -i 's/a/b/' in.txt", "sed 's/a/b/' in.txt", "sed -n '1w x' in.txt", "sed -n '1,2p' -"], /sed runs only/);
  refuses(['find src -exec rm {} ;', 'find src -delete', 'find src -fprint x', 'find src -execdir ls ;'], /is not a test of a read/);
  refuses(['printf -v x y'], /sets a variable/);
});

test('git runs only in the project, also through -C and cd', () => {
  reads(['git -C src status', 'cd src && git status']);
  refuses(['git -C planted/evil diff HEAD~1 HEAD', 'cd planted/evil && git log'], /another repository than the project's\. Run git from the project folder/);
  refuses(['cd planted/ev* && git log', 'cd planted/evi? && git status', 'cd ~/planted/evil && git log', 'cd $HOME && git log', 'git -C planted/ev* log', 'git -C src -C ~/x log'], /takes one literal folder/);
  refuses(['git -C nowhere log'], /names no folder/);
});

test('a redirection writes only inside the step folder, by an absolute path on a line with cd', () => {
  reads([`echo x > ${STEP}/a.js`, `cd src; echo x > ${STEP}/b.js`, 'cat in.txt > /dev/null 2>&1']);
  refuses(['(cd src); echo x > a.js', 'cd src | cat; echo x > a.js'], /relative on a line with cd/);
  refuses(['echo x > src/cart.ts', 'echo x > /tmp/out', 'echo x &> src/a', 'echo x >| src/a', 'cat <> src/a'], /outside your step folder/);
  refuses(['echo x > "$TMPDIR/out"', `echo x > ${STEP}/*`], /is not a literal path/);
  blocks(bash(reader, `echo '{}' > ${STEP}/request.json`), /request\.json is your coordinator/);
});

test('node runs only the read scripts of this plugin', () => {
  refuses([`node $CLAUDE_PLUGIN_ROOT/scripts/tree-hash.mjs --patch ${SHOP}/src/a.js`, `node $CLAUDE_PLUGIN_ROOT/scripts/role-step.mjs finder --repo /tmp`, `node $CLAUDE_PLUGIN_ROOT/scripts/banner.mjs`], /node runs only/);
  refuses(['node $OTHER/scripts/role-result-check.mjs x'], /the expansion \$OTHER/);
  const stack = agent(SHOP, 'shop:x', STEP);
  passes(bash(stack, 'npm test'), 'the twin: an agent of a plugin the kit does not know');
});

test('prove-test runs only with may-run-tests and a test line of the base CLAUDE.md', () => {
  const prove = `node $CLAUDE_PLUGIN_ROOT/skills/review/scripts/prove-test.mjs src/cart.ts`;
  const allowed = step(SHOP, 'verifier', 'r9', { 'may-run-tests': true });
  const verifier = agent(SHOP, 'mochi:verifier', allowed);
  const mutant = `${allowed}/mutant.txt`;
  passes(bash(verifier, `${prove} ${mutant} -- node --test`));
  passes(bash(verifier, `${prove} ${mutant} --timeout 30 -- sh -c 'node --test'`), 'the line as one sh -c word');
  for (const command of [`${prove} ${mutant} -- npm run typecheck`, `${prove} ${mutant} -- rm -rf ../../x`, `${prove} ${mutant} -- node --test src/cart.test.ts`, `${prove} ${mutant} -- sh -c 'node --test; rm -rf x'`, `${prove} ${mutant} -- sh -c node --test`])
    blocks(bash(verifier, command), /must be a test line of the CLAUDE\.md.*`node --test`/, command);
  const denied = agent(SHOP, 'mochi:verifier', step(SHOP, 'verifier', 'r9'));
  blocks(bash(denied, `${prove} ${mutant} -- node --test`), /may-run-tests is not true/);
  // A CLAUDE.md that the change adds owns nothing: the base's root one does.
  mkdirSync(join(SHOP, 'lib'), { recursive: true });
  writeFileSync(join(SHOP, 'lib/CLAUDE.md'), '## Verification\n\n```bash\nnpm test\n```\n');
  blocks(bash(verifier, `node $CLAUDE_PLUGIN_ROOT/skills/review/scripts/prove-test.mjs lib/a.ts ${mutant} -- npm test`), /must be a test line/);
  passes(bash(verifier, `node $CLAUDE_PLUGIN_ROOT/skills/review/scripts/prove-test.mjs lib/a.ts ${mutant} -- node --test`));
});

test('a read-only agent with no step folder still reads', () => {
  const barRaiser = agent(SHOP, 'mochi:05-032-mendicant-bias', 'Challenge .mochi/plans/x.md');
  passes(bash(barRaiser, 'git log --oneline -5 && cat CLAUDE.md'));
  blocks(bash(barRaiser, 'echo x > /tmp/plan-notes.md'), /no step folder/);
});

test("a stack reviewer reads, and $CLAUDE_PLUGIN_ROOT is never its plugin's root", () => {
  const dir = repo('roles-stack-');
  const root = join(PLUGINS, 'mochi-react');
  plant(dir, 'mochi-react.json', { plugin: 'mochi-react', root, stack: join(root, 'scripts/stack.mjs'), conventions: [] });
  const reviewer = agent(dir, 'mochi-react:000-tragic-solitude', 'review src');
  passes(bash(reviewer, 'git diff HEAD -- src && cat src/cart.ts'));
  blocks(bash(reviewer, 'npm test'), /not a read command/);
  blocks(bash(reviewer, 'node $CLAUDE_PLUGIN_ROOT/scripts/verify-on-stop.mjs'), /node runs only a script of the mochi plugin/);
  blocks(bash(reviewer, `node ${join(root, 'scripts/lint-edited-file.mjs')}`), /node runs only the kit's read scripts/);
});

test('a check that throws blocks an agent, and a broken registry only names no plugin', () => {
  const dir = repo('roles-throw-');
  const folder = step(dir, 'finder');
  const input = write(agent(dir, 'mochi:finder', folder), join(folder, 'result.json'));
  passes(input, 'the twin: a readable index');
  // git ls-files fails on a corrupt index, so the check of .mochi/ throws.
  writeFileSync(join(dir, '.git/index'), 'not an index');
  blocks(input, /the role check of this call failed/);
  passes({ ...input, agent_id: undefined }, 'the main session is never blocked');
  const stack = repo('roles-registry-');
  plant(stack, 'mochi-react.json', null, { raw: 'not JSON' });
  passes(bash(agent(stack, 'mochi-react:000-tragic-solitude', 'x'), 'npm test'), 'a registry that cannot be read names no plugin');
  // A registry folder that is not the user's own counts as hostile: the
  // plugin's agents stay read-only.
  chmodSync(registryDir(stack), 0o777);
  blocks(bash(agent(stack, 'mochi-react:000-tragic-solitude', 'x'), 'npm test'), /not a read command/);
  blocks(bash(agent(stack, 'mochi:finder', 'x'), 'npm test'), /not a read command/, "the twin: mochi's own agents are still held");
});

test('hooks.json runs the hook on the file tools and Bash, and not on reads', () => {
  const hooks = JSON.parse(readFileSync(fileURLToPath(new URL('../plugins/mochi/hooks/hooks.json', import.meta.url)), 'utf8'));
  const entry = hooks.hooks.PreToolUse.find(({ hooks: list }) => list.some(({ command }) => command.endsWith('/scripts/guard-roles.mjs')));
  assert.ok(entry, 'a PreToolUse entry runs guard-roles.mjs');
  assert.equal(entry.hooks[0].command, 'node "${CLAUDE_PLUGIN_ROOT}"/scripts/guard-roles.mjs');
  const matcher = new RegExp(`^(?:${entry.matcher})$`);
  for (const tool of ['Bash', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit']) assert.match(tool, matcher, tool);
  for (const tool of ['Read', 'Grep', 'Glob', 'Agent', 'SubagentHandback']) assert.doesNotMatch(tool, matcher, tool);
});

test('a repository path with a space, and a step past 99, still bind', () => {
  const parent = join(tempDir('roles-space-'), 'My Projects');
  mkdirSync(join(parent, 'shop'), { recursive: true });
  const dir = realpathSync(join(parent, 'shop'));
  spawnSync('bash', ['-c', 'git init -q -b main && git -c user.name=shop -c user.email=shop@example.invalid commit -q --allow-empty -m init'], { cwd: dir, env: ENV });
  const folder = step(dir, 'finder');
  for (const prompt of [folder, `\`${folder}\``, `"${folder}"`, `Run as the finder role for the step folder \`${folder}\`: read it.`])
    passes(write(agent(dir, 'mochi:finder', prompt), join(folder, 'result.json')), prompt);
  blocks(write(agent(dir, 'mochi:finder', folder), join(dir, 'x.md')), /outside your step folder/, 'the twin: a write outside it');
  const late = join(dir, '.mochi/runs/r1/100-finder');
  mkdirSync(late, { recursive: true });
  writeFileSync(join(late, 'request.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(folder, 'request.json'), 'utf8')), step: '100-finder' }));
  passes(write(agent(dir, 'mochi:finder', late), join(late, 'result.json')), 'step 100');
});

test('a role whose shell left the repository is told to cd back', () => {
  const outside = dirname(SHOP);
  const lost = { ...reader, cwd: outside };
  blocks(write(lost, join(STEP, 'result.json')), /outside the project's repository.*cd back into the project first/);
  blocks(bash(lost, `git -C ${SHOP} diff main...HEAD`), /outside the project's repository.*cd back into the project first/);
  passes(write(reader, join(STEP, 'result.json')), 'the twin: from inside the project');
});

test('prove-test reads a prose Verification, its placeholders, and more test runners', () => {
  const dir = repo('roles-prose-');
  writeFileSync(join(dir, 'CLAUDE.md'), '# Reports\n\n## Verification\n\n- Test: `node --test` (one file: `node --test src/<name>.test.mjs`)\n- Web: `cd web && npm test`\n- Ruby: `bundle exec rspec`\n- Lint: `npm run lint`\n\n## Notes\n\n- `rm -rf tmp`\n');
  spawnSync('bash', ['-c', 'git add -A && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m claude'], { cwd: dir, env: ENV });
  const folder = step(dir, 'verifier', 'r1', { 'may-run-tests': true });
  const verifier = agent(dir, 'mochi:verifier', folder);
  const prove = `node $CLAUDE_PLUGIN_ROOT/skills/review/scripts/prove-test.mjs src/cart.ts ${folder}/mutant.txt --`;
  for (const command of ['node --test', 'node --test src/cart.test.mjs', "sh -c 'cd web && npm test'", 'bundle exec rspec']) passes(bash(verifier, `${prove} ${command}`), command);
  for (const command of ['node --test src/../x.test.mjs', 'node --test lib/cart.test.mjs', 'npm run lint', 'rm -rf tmp'])
    blocks(bash(verifier, `${prove} ${command}`), /must be a test line/, command);
  blocks(bash(verifier, `${prove} cd web`), /`sh -c 'cd web && npm test'`/, 'the reason gives the sh -c form of a line with two commands');
});

test('a registry entry that is not an object is skipped, and the others still hold their agents', () => {
  const dir = repo('roles-null-');
  const root = join(PLUGINS, 'mochi-react');
  plant(dir, 'mochi-react.json', { plugin: 'mochi-react', root, stack: join(root, 'scripts/stack.mjs'), conventions: [] });
  plant(dir, 'broken.json', null, { raw: 'null' });
  const reviewer = agent(dir, 'mochi-react:000-tragic-solitude', 'review src');
  passes(bash(reviewer, 'cat src/cart.ts'), 'the twin: it still reads');
  blocks(bash(reviewer, 'npm test'), /not a read command/, 'the good entry still holds its reviewer');
  blocks(bash(reviewer, 'rm -rf src'), /not a read command/);
});

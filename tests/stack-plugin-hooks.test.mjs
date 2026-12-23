// The hook scripts of mochi-react and mochi-python, run as Claude Code runs
// them, on temp packages with fake tools.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, sh, tempDir } from './eval-fixture.mjs';

const PLUGINS = fileURLToPath(new URL('../plugins/', import.meta.url));
// The hooks keep their state in the temp folder: one of its own for each run
// of this file, so that runs in parallel do not share a fingerprint.
const TMP = tempDir('stack-tmp-');
let sessions = 0;
const session = () => `s${process.pid}-${(sessions += 1)}`;

const write = (path, text, mode) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  if (mode) chmodSync(path, mode);
};
// The hooks' own settings, and UV_NO_SYNC, come from each test, not from the
// shell that runs the tests.
const hookEnv = (env = {}) => ({
  ...Object.fromEntries(Object.entries(ENV).filter(([name]) => !/^(MOCHI_VERIFY_|UV_NO_SYNC$)/.test(name))),
  TMPDIR: TMP,
  ...env,
});
const hook = (plugin, script, input, env = {}) => {
  const result = spawnSync(process.execPath, [join(PLUGINS, plugin, 'scripts', script)], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    env: hookEnv(env),
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};
const stop = (plugin, cwd, session, env) => hook(plugin, 'verify-on-stop.mjs', { hook_event_name: 'Stop', session_id: session, cwd }, env);
const commitAll = (dir) => sh(dir, 'git add -A && git -c user.name=shop -c user.email=shop@example.invalid commit -q -m base');

// A repository with a React + Fluent package in packages/web, beside a
// package that is not React. Its test script logs each run to runs.log.
const reactRepo = (test = 'echo ran >> runs.log', typecheck) => {
  const dir = tempDir('stack-react-');
  sh(dir, 'git init -q -b main');
  write(join(dir, 'package.json'), JSON.stringify({ name: 'root', private: true }));
  write(join(dir, 'packages/api/package.json'), JSON.stringify({ name: 'api', scripts: { test: 'echo api >> runs.log' } }));
  write(
    join(dir, 'packages/web/package.json'),
    JSON.stringify({ name: 'web', dependencies: { react: '19', '@fluentui/react-components': '9' }, scripts: { ...(typecheck && { typecheck }), test } }),
  );
  write(join(dir, 'packages/web/src/a.ts'), 'export const a = 1;\n');
  write(join(dir, 'packages/web/src/c.ts'), 'export const c = 1;\n');
  commitAll(dir);
  return dir;
};
const runs = (dir, pkg = 'packages/web') => (existsSync(join(dir, pkg, 'runs.log')) ? readFileSync(join(dir, pkg, 'runs.log'), 'utf8').trim().split('\n').length : 0);

test('react: a turn that only deletes a file, or moves it out of its package, runs the checks of that package', () => {
  const dir = reactRepo();
  sh(dir, 'rm packages/web/src/c.ts');
  assert.equal(stop('mochi-react', dir, session()).status, 0);
  assert.equal(runs(dir), 1, 'a deletion');
  sh(dir, 'git checkout -q -- . && git mv packages/web/src/a.ts packages/api/a.ts');
  const result = stop('mochi-react', dir, session());
  assert.equal(result.status, 0, result.stderr);
  assert.equal(runs(dir), 2, 'the package that lost the file');
  assert.equal(runs(dir, 'packages/api'), 0, 'the other package is not React');
});

test('react: a package.json that is not valid JSON is reported, not a crash', () => {
  const dir = reactRepo();
  sh(dir, 'echo "{ broken" > packages/web/package.json');
  const result = stop('mochi-react', dir, session());
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /`package\.json` in .*packages\/web is not valid JSON/);
});

test('react: a change to package.json runs the checks', () => {
  const dir = reactRepo();
  sh(dir, 'cd packages/web && node -e "const p=require(\'./package.json\'); p.version=\'2\'; require(\'fs\').writeFileSync(\'package.json\', JSON.stringify(p))"');
  stop('mochi-react', dir, session());
  assert.equal(runs(dir), 1);
});

test('react: a check that does not finish is reported once, the next is not run, and the next Stop passes', () => {
  const dir = reactRepo('echo ran >> runs.log', 'sleep 8 & sleep 8');
  sh(dir, 'echo "export const d = 1;" > packages/web/src/d.ts');
  const id = session();
  const started = Date.now();
  const first = stop('mochi-react', dir, id, { MOCHI_VERIFY_DEADLINE_SECONDS: '2' });
  assert.ok(Date.now() - started < 20000, 'a child process that holds the output does not keep the hook waiting');
  assert.equal(first.status, 2);
  assert.match(first.stderr, /`typecheck` did not finish in 2 s/);
  assert.match(first.stderr, /`test` not run: no time left before the deadline/);
  assert.equal(runs(dir), 0);
  assert.equal(stop('mochi-react', dir, id, { MOCHI_VERIFY_DEADLINE_SECONDS: '2' }).status, 0);
});

test('react: a failing check blocks once for the same files', () => {
  const dir = reactRepo('echo broken && exit 1');
  sh(dir, 'echo "export const d = 1;" > packages/web/src/d.ts');
  const id = session();
  const first = stop('mochi-react', dir, id);
  assert.equal(first.status, 2);
  assert.match(first.stderr, /`test` failed/);
  assert.match(first.stderr, /broken/);
  assert.equal(stop('mochi-react', dir, id).status, 0);
});

// A FastAPI project with a mypy config and fake mypy and pytest in .venv,
// which log their arguments to tools.log.
const pythonRepo = ({ mypy = 'exit 0', pytest = 'exit 0' } = {}) => {
  const dir = tempDir('stack-python-');
  sh(dir, 'git init -q -b main');
  write(join(dir, 'pyproject.toml'), '[project]\nname = "shipping"\ndependencies = ["fastapi"]\n\n[tool.mypy]\nstrict = true\n');
  for (const [tool, body] of [
    ['mypy', mypy],
    ['pytest', pytest],
  ])
    write(join(dir, '.venv/bin', tool), `#!/bin/bash\necho "${tool} $*" >> tools.log\n${body}\n`, 0o755);
  write(join(dir, '.gitignore'), '.venv/\ntools.log\n');
  write(join(dir, 'app/a.py'), 'A = 1\n');
  write(join(dir, 'app/b.py'), 'B = 1\n');
  commitAll(dir);
  return dir;
};
const tools = (dir) => (existsSync(join(dir, 'tools.log')) ? readFileSync(join(dir, 'tools.log'), 'utf8').trim().split('\n').map((line) => line.trim()) : []);

test('python: mypy gets only the existing files, and the deleted one still starts the checks', () => {
  const dir = pythonRepo();
  sh(dir, 'rm app/a.py && echo "B = 2" > app/b.py');
  const result = stop('mochi-python', dir, session());
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(tools(dir), ['mypy app/b.py', 'pytest -q -x']);
});

test('python: a turn that only deletes, renames away, or changes config, skips mypy and runs the rest', () => {
  for (const change of ['rm app/a.py', 'git mv app/a.py app/a.py.bak', 'printf "\\n[tool.pytest.ini_options]\\n" >> pyproject.toml']) {
    const dir = pythonRepo();
    sh(dir, change);
    const result = stop('mochi-python', dir, session());
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(tools(dir), ['pytest -q -x'], change);
  }
});

test('python: mypy with files in mypy.ini runs on a change to that file', () => {
  const dir = pythonRepo();
  sh(dir, 'printf "[mypy-tests.*]\\nignore_errors = True\\n[mypy]\\nfiles = app\\n" > mypy.ini');
  stop('mochi-python', dir, session());
  assert.deepEqual(tools(dir), ['mypy', 'pytest -q -x']);
});

test('python: a failing check reaches Claude with its output', () => {
  const dir = pythonRepo({ mypy: 'echo "app/b.py:1: error: Name shop is not defined"; exit 1' });
  sh(dir, 'echo "B = shop" > app/b.py');
  const result = stop('mochi-python', dir, session());
  assert.equal(result.status, 2);
  assert.match(result.stderr, /`mypy app\/b\.py` failed/);
  assert.match(result.stderr, /app\/b\.py:1: error: Name shop is not defined/);
});

test('python: a check that does not finish is reported once, and the next is not run', () => {
  const dir = pythonRepo({ mypy: 'sleep 8 & sleep 8' });
  sh(dir, 'echo "B = 2" > app/b.py');
  const id = session();
  const first = stop('mochi-python', dir, id, { MOCHI_VERIFY_DEADLINE_SECONDS: '2' });
  assert.equal(first.status, 2);
  assert.match(first.stderr, /`mypy app\/b\.py` did not finish in 2 s/);
  assert.match(first.stderr, /`pytest -q -x` not run: no time left before the deadline/);
  assert.equal(stop('mochi-python', dir, id, { MOCHI_VERIFY_DEADLINE_SECONDS: '2' }).status, 0);
});

// The plugins install apart, so each keeps its own copy of the module that
// reads the CLAUDE.md verification block. The copies are the same bytes, so
// the module cases run against one of them.
const moduleOf = (plugin) => join(PLUGINS, plugin, 'scripts', 'claude-md.mjs');
const { verificationCommands } = await import(moduleOf('mochi-react'));

test('the three plugins keep the same CLAUDE.md module', () => {
  for (const plugin of ['mochi', 'mochi-python']) assert.equal(readFileSync(moduleOf(plugin), 'utf8'), readFileSync(moduleOf('mochi-react'), 'utf8'), plugin);
});

test('CLAUDE.md: the commands of the Verification block only, without comments and with continued lines', () => {
  const dir = tempDir('claude-md-');
  write(
    join(dir, 'CLAUDE.md'),
    [
      '# Shop',
      '',
      'Tests: `npm test`. One file: `npm test -- src/cart.test.ts`.',
      '',
      '## Setup',
      '',
      '```bash',
      'npm install',
      '```',
      '',
      '## Verification',
      '',
      'Run from this folder before calling a change done:',
      '',
      '```text',
      'not a command',
      '```',
      '',
      '```bash',
      'npm run typecheck   # tsc -b, the solution config',
      '',
      '# lint enforces the layers',
      'npm run lint',
      'npm test -- \\',
      '  --run',
      '```',
      '',
      '```bash',
      'echo not this block',
      '```',
      '',
      '## Before a push to an open PR',
      '',
      '```bash',
      'npm run e2e',
      '```',
    ].join('\n'),
  );
  assert.deepEqual(verificationCommands(join(dir, 'src'), dir), {
    dir,
    commands: ['npm run typecheck   # tsc -b, the solution config', 'npm run lint', 'npm test -- \\\n  --run'],
  });
});

test('CLAUDE.md: CRLF line ends are not part of a command, and a last line that ends in \\ is kept', () => {
  const dir = tempDir('claude-md-');
  write(join(dir, 'CLAUDE.md'), '## Verification\r\n\r\n```bash\r\nnpm test -- \\\r\n  --run\r\nmake check \\\r\n```\r\n');
  assert.deepEqual(verificationCommands(dir, dir), { dir, commands: ['npm test -- \\\n  --run', 'make check \\'] });
});

test('CLAUDE.md: the nearest file counts, and one without a block gives none', () => {
  const dir = tempDir('claude-md-');
  write(join(dir, 'CLAUDE.md'), '## Verification\n\n```bash\nmake check\n```\n');
  write(join(dir, 'packages/web/CLAUDE.md'), '# Web\n\n## Scope override\n\nThe root commands do not apply here.\n');
  write(join(dir, 'packages/web/src/a.ts'), 'export const a = 1;\n');
  assert.equal(verificationCommands(join(dir, 'packages/web/src'), dir), undefined, 'a closer file without a block');
  assert.deepEqual(verificationCommands(join(dir, 'packages/api'), dir), { dir, commands: ['make check'] }, 'the root file');
  assert.equal(verificationCommands(join(dir, 'packages/api'), join(dir, 'packages')), undefined, 'not above the root it is given');
});

// A CLAUDE.md with these commands in its Verification block.
const block = (...commands) => `# Package\n\n## Verification\n\n\`\`\`bash\n${commands.join('\n')}\n\`\`\`\n`;
const lines = (path) => (existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : []);
const isRunning = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
// Waits for a condition, for at most `ms`, and gives its last value.
const waitFor = async (condition, ms) => {
  for (const end = Date.now() + ms; !condition() && Date.now() < end; ) await new Promise((done) => setTimeout(done, 50));
  return condition();
};
// A line whose child writes its pid, then runs far past any deadline here.
const LONG_LINE = "sh -c 'echo $$ > child.pid; sleep 30' && true";
const childPid = (dir) => Number(readFileSync(join(dir, 'child.pid'), 'utf8'));

test('react: the CLAUDE.md block runs from its folder in place of the scripts, and a failing line blocks with its output', () => {
  const dir = reactRepo();
  write(join(dir, 'packages/web/CLAUDE.md'), block('pwd >> block.log', 'echo "lint: 2 problems" && exit 3', 'pwd >> block.log'));
  sh(dir, 'echo "export const d = 1;" > packages/web/src/d.ts');
  const result = stop('mochi-react', dir, session());
  assert.equal(result.status, 2);
  assert.match(result.stderr, /`echo "lint: 2 problems" && exit 3` failed in .*packages\/web:\nlint: 2 problems/);
  assert.deepEqual(lines(join(dir, 'packages/web/block.log')).map((line) => line.endsWith('packages/web')), [true, true], 'each line, from the folder of the CLAUDE.md');
  assert.equal(runs(dir), 0, 'not the test script');
});

test('react: a failing line with long output keeps its last 60 lines and says how many it cut', () => {
  const dir = reactRepo();
  write(join(dir, 'packages/web/CLAUDE.md'), block('seq 1 100 && exit 1'));
  sh(dir, 'echo "export const d = 1;" > packages/web/src/d.ts');
  const result = stop('mochi-react', dir, session());
  assert.equal(result.status, 2);
  assert.match(result.stderr, /failed in .*packages\/web:\n\[40 earlier lines cut; run `seq 1 100 && exit 1` in .*packages\/web to see them\]\n41\n/);
  assert.match(result.stderr, /\n100\n?$/);
});

test('react: a CLAUDE.md that cannot be read is reported with its path', () => {
  const dir = reactRepo();
  mkdirSync(join(dir, 'packages/web/CLAUDE.md'));
  sh(dir, 'echo "export const d = 1;" > packages/web/src/d.ts');
  const result = stop('mochi-react', dir, session());
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Could not read `CLAUDE\.md` in .*packages\/web: /);
  assert.doesNotMatch(result.stderr, /package\.json/);
});

test('react: a closer CLAUDE.md without a block, or the off switch, keeps the scripts', () => {
  const dir = reactRepo();
  write(join(dir, 'CLAUDE.md'), block('echo root >> root.log'));
  write(join(dir, 'packages/web/CLAUDE.md'), '# Web\n\n## Scope override\n\nThe root commands do not apply here.\n');
  sh(dir, 'echo "export const d = 1;" > packages/web/src/d.ts');
  stop('mochi-react', dir, session());
  assert.equal(runs(dir), 1);
  assert.equal(existsSync(join(dir, 'root.log')), false);
  sh(dir, 'rm packages/web/CLAUDE.md && echo "export const e = 1;" > packages/web/src/e.ts');
  stop('mochi-react', dir, session(), { MOCHI_VERIFY_FROM_CLAUDE_MD: '0' });
  assert.equal(runs(dir), 2, 'the off switch');
  assert.equal(existsSync(join(dir, 'root.log')), false);
});

test('react: packages that share a CLAUDE.md run its block one time, even without scripts', () => {
  const dir = reactRepo();
  write(join(dir, 'packages/admin/package.json'), JSON.stringify({ name: 'admin', dependencies: { react: '19', '@fluentui/react-components': '9' } }));
  write(join(dir, 'CLAUDE.md'), block('echo ran >> shared.log'));
  sh(dir, 'echo "export const d = 1;" > packages/web/src/d.ts && mkdir -p packages/admin/src && echo "export const a = 1;" > packages/admin/src/a.ts');
  const result = stop('mochi-react', dir, session());
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(lines(join(dir, 'shared.log')), ['ran']);
  sh(dir, 'rm shared.log && echo "export const b = 1;" > packages/admin/src/b.ts');
  stop('mochi-react', dir, session());
  assert.deepEqual(lines(join(dir, 'shared.log')), ['ran'], 'a package with a block and no scripts');
});

test('react: at the deadline a compound line stops with its children, and the next line is not run', async () => {
  const dir = reactRepo();
  write(join(dir, 'packages/web/CLAUDE.md'), block(LONG_LINE, 'echo next'));
  sh(dir, 'echo "export const d = 1;" > packages/web/src/d.ts');
  const result = stop('mochi-react', dir, session(), { MOCHI_VERIFY_DEADLINE_SECONDS: '2' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /did not finish in 2 s/);
  assert.match(result.stderr, /`echo next` not run: no time left before the deadline/);
  assert.equal(await waitFor(() => !isRunning(childPid(join(dir, 'packages/web'))), 5000), true, 'the child of the line is stopped too');
});

test('react: a hook that is stopped stops the running line with its children', async () => {
  const dir = reactRepo();
  const web = join(dir, 'packages/web');
  write(join(web, 'CLAUDE.md'), block(LONG_LINE));
  sh(dir, 'echo "export const d = 1;" > packages/web/src/d.ts');
  const child = spawn(process.execPath, [join(PLUGINS, 'mochi-react', 'scripts', 'verify-on-stop.mjs')], { env: hookEnv(), stdio: ['pipe', 'ignore', 'ignore'] });
  child.stdin.end(JSON.stringify({ hook_event_name: 'Stop', session_id: session(), cwd: dir }));
  assert.equal(await waitFor(() => existsSync(join(web, 'child.pid')), 10000), true, 'the line started');
  const exited = new Promise((done) => child.on('exit', done));
  child.kill('SIGTERM');
  await exited;
  assert.equal(await waitFor(() => !isRunning(childPid(web)), 5000), true, 'the child of the line is stopped too');
});

test('python: the CLAUDE.md block runs in place of the tools, one time for projects that share it, without a uv sync, and the off switch keeps the tools', () => {
  const dir = pythonRepo();
  write(join(dir, 'CLAUDE.md'), block('echo "UV_NO_SYNC=$UV_NO_SYNC" >> block.log', 'echo "2 failed" && exit 1'));
  write(join(dir, 'services/billing/pyproject.toml'), '[project]\nname = "billing"\ndependencies = ["fastapi"]\n');
  write(join(dir, 'services/billing/app/c.py'), 'C = 1\n');
  sh(dir, 'echo "B = 2" > app/b.py');
  const result = stop('mochi-python', dir, session());
  assert.equal(result.status, 2);
  assert.match(result.stderr, /`echo "2 failed" && exit 1` failed in .*:\n2 failed/);
  assert.deepEqual(lines(join(dir, 'block.log')), ['UV_NO_SYNC=1'], 'one run for the two projects');
  assert.deepEqual(tools(dir), [], 'not mypy or pytest');
  sh(dir, 'rm -r services && echo "B = 3" > app/b.py');
  stop('mochi-python', dir, session(), { MOCHI_VERIFY_FROM_CLAUDE_MD: '0' });
  assert.deepEqual(tools(dir), ['mypy app/b.py', 'pytest -q -x']);
});

test('python: a CLAUDE.md without a block keeps the tools', () => {
  const dir = pythonRepo();
  write(join(dir, 'CLAUDE.md'), '# Shipping\n\nA FastAPI service.\n');
  sh(dir, 'echo "B = 2" > app/b.py');
  stop('mochi-python', dir, session());
  assert.deepEqual(tools(dir), ['mypy app/b.py', 'pytest -q -x']);
});

for (const [plugin, skill, preset, repo, cwd] of [
  ['mochi-python', 'service-layer', 'ruff-lint.toml', pythonRepo, ''],
  ['mochi-react', 'architecture', 'eslint-mochi.mjs', reactRepo, 'packages/web'],
])
  test(`${plugin}: a skill that names its preset reaches Claude with the path resolved`, () => {
    const root = join(PLUGINS, plugin);
    const result = spawnSync(process.execPath, [join(root, 'scripts', 'inject-matching-skills.mjs'), skill], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: session(), cwd: join(repo(), cwd) }),
      encoding: 'utf8',
      env: hookEnv({ CLAUDE_PLUGIN_ROOT: root }),
    });
    const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    assert.ok(context.includes(`${root}/presets/${preset}`), 'the preset path');
    assert.ok(!context.includes('${CLAUDE_PLUGIN_ROOT}'));
  });

const edited = (plugin, file) => hook(plugin, 'lint-edited-file.mjs', { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: file } });

test('react lint: problems block, a crash tells Claude without blocking, and no linter is silent', () => {
  const dir = reactRepo();
  const file = join(dir, 'packages/web/src/a.ts');
  const eslint = (body) => write(join(dir, 'packages/web/node_modules/.bin/eslint'), `#!/bin/bash\n${body}\n`, 0o755);
  write(join(dir, 'packages/web/eslint.config.mts'), 'export default [];\n');
  assert.deepEqual(edited('mochi-react', file), { status: 0, stdout: '', stderr: '' }, 'no eslint');
  eslint('echo "a.ts:1 no-unused-vars"; exit 1');
  let result = edited('mochi-react', file);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /still reports problems/);
  eslint('echo "Oops! Something went wrong! :(" >&2; echo "ESLint: 10.14.0" >&2; echo "SyntaxError: eslint.config.mts: Unexpected token" >&2; exit 2');
  result = edited('mochi-react', file);
  assert.equal(result.status, 0);
  const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
  assert.match(context, /^ESLint could not run on .*a\.ts: /);
  assert.match(context, /SyntaxError: eslint\.config\.mts: Unexpected token/, 'the cause, not only the first line');
  write(join(dir, 'packages/web/node_modules/.bin/eslint'), 'not a program', 0o644);
  assert.deepEqual(edited('mochi-react', file), { status: 0, stdout: '', stderr: '' }, 'a linter that cannot start');
});

test('python lint: a Ruff crash tells Claude without blocking', () => {
  const dir = pythonRepo();
  write(join(dir, '.venv/bin/ruff'), '#!/bin/bash\necho "ruff failed: invalid pyproject.toml" >&2\nexit 2\n', 0o755);
  const result = edited('mochi-python', join(dir, 'app/a.py'));
  assert.equal(result.status, 0);
  assert.match(JSON.parse(result.stdout).hookSpecificOutput.additionalContext, /Ruff could not run on .*a\.py: ruff failed: invalid pyproject\.toml/);
  write(join(dir, '.venv/bin/ruff'), '#!/bin/bash\necho "a.py:1 F401"\nexit 1\n', 0o755);
  assert.equal(edited('mochi-python', join(dir, 'app/a.py')).status, 2);
  write(join(dir, '.venv/bin/ruff'), 'not a program', 0o644);
  assert.deepEqual(edited('mochi-python', join(dir, 'app/a.py')), { status: 0, stdout: '', stderr: '' }, 'a Ruff that cannot start');
});

// A Bash call as the hooks get it. `changed` is what Claude Code recorded.
const bash = (cwd, command, { changed, deleted, ...rest } = {}) => ({
  hook_event_name: 'PostToolUse',
  tool_name: 'Bash',
  cwd,
  tool_input: { command },
  tool_response: { stdout: '', ...(changed && { bashEditDiff: { changedFiles: changed, ...(deleted && { deletedFiles: deleted }) } }) },
  ...rest,
});
// The first line of the context that the hook adds for one skill, or ''.
const added = (plugin, skill, root, input) => {
  const result = spawnSync(process.execPath, [join(PLUGINS, plugin, 'scripts/inject-matching-skills.mjs'), skill], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    env: hookEnv({ CLAUDE_PLUGIN_ROOT: join(PLUGINS, plugin), CLAUDE_PROJECT_DIR: root }),
  });
  assert.equal(result.status, 0, result.stderr);
  if (!result.stdout) return '';
  const { hookEventName, additionalContext } = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(hookEventName, input.hook_event_name);
  return additionalContext.split('\n')[0];
};

// A FastAPI project in services/shipping, beside one that is not FastAPI.
const pythonMonorepo = () => {
  const dir = tempDir('stack-services-');
  write(join(dir, 'services/shipping/pyproject.toml'), '[project]\nname = "shipping"\ndependencies = ["fastapi"]\n');
  write(join(dir, 'services/shipping/app/a.py'), 'A = 1\n');
  write(join(dir, 'services/report/pyproject.toml'), '[project]\nname = "report"\ndependencies = ["click"]\n');
  write(join(dir, 'services/report/a.py'), 'A = 1\n');
  return dir;
};

for (const { plugin, skill, repo, pkg, other, file } of [
  { plugin: 'mochi-react', skill: 'architecture', repo: reactRepo, pkg: 'packages/web', other: 'packages/api', file: 'src/a.ts' },
  { plugin: 'mochi-python', skill: 'service-layer', repo: pythonMonorepo, pkg: 'services/shipping', other: 'services/report', file: 'app/a.py' },
]) {
  const applies = `The ${plugin} \`${skill}\` skill applies to `;
  const folder = dirname(file);

  test(`${plugin}: a Bash command about a package adds its conventions one time, and names the package`, () => {
    const dir = repo();
    const path = join(pkg, file);
    write(join(dir, pkg, folder, 'new.txt'), 'hello\n');
    for (const [what, input] of [
      ['a cat', bash(dir, `cat ${path}`)],
      ['an absolute path in quotes', bash(dir, `head -5 "${join(dir, path)}"`)],
      ['a path after =', bash(dir, `make --directory=${pkg}`)],
      ['a glob', bash(dir, `wc -l ${pkg}/${folder}/a*`)],
      ['a cd into the package', bash(join(dir, pkg), `cd ${pkg}`)],
      ['a heredoc write', bash(dir, `cat >${pkg}/${folder}/new.txt <<'EOF'\nhello\nEOF`)],
      ['a file that only the diff names', bash(dir, 'npm run generate', { changed: [join(dir, path)] })],
      ['a command that fails', bash(dir, `cat ${path}; ls -d missing`, { hook_event_name: 'PostToolUseFailure', tool_response: undefined, error: 'Exit code 1' })],
    ]) {
      const id = session();
      assert.ok(added(plugin, skill, dir, { ...input, session_id: id }).startsWith(`${applies}${pkg}.`), what);
      assert.equal(added(plugin, skill, dir, { ...input, session_id: id }), '', `${what}, a second time`);
    }
  });

  test(`${plugin}: a Bash command about another package adds nothing, and a later one about this package does`, () => {
    const dir = repo();
    const id = session();
    assert.equal(added(plugin, skill, dir, { ...bash(dir, `cat ${other}/* && git status`), session_id: id }), '');
    assert.ok(added(plugin, skill, dir, { ...bash(dir, `ls ${pkg}`), session_id: id }).startsWith(`${applies}${pkg}.`));
  });

  test(`${plugin}: a broken manifest or a malformed diff does not hide the package that a Bash command names`, () => {
    const dir = repo();
    write(join(dir, 'broken/package.json'), '{ broken');
    write(join(dir, 'broken/pyproject.toml'), '[project\n');
    for (const bashEditDiff of [null, 'none', { changedFiles: 'none' }, { changedFiles: [null, 7] }])
      assert.ok(added(plugin, skill, dir, { ...bash(dir, `ls broken ${pkg}`), tool_response: { bashEditDiff }, session_id: session() }).startsWith(applies));
  });

  test(`${plugin}: Read keeps to the paths of the skill, and a role of the kit gets nothing from Bash`, () => {
    const dir = repo();
    const read = (name) => ({ hook_event_name: 'PostToolUse', tool_name: 'Read', cwd: dir, tool_input: { file_path: join(dir, pkg, name) }, session_id: session() });
    write(join(dir, pkg, 'notes.txt'), 'notes\n');
    assert.equal(added(plugin, skill, dir, read('notes.txt')), '');
    const covered = plugin === 'mochi-react' ? file : 'app/ship/handler.py';
    assert.ok(added(plugin, skill, dir, read(covered)).startsWith(`${applies}${join(pkg, covered)}.`));
    const command = { ...bash(dir, `cat ${pkg}/${file}`), session_id: session() };
    assert.equal(added(plugin, skill, dir, { ...command, agent_type: 'mochi:builder' }), '');
    assert.ok(added(plugin, skill, dir, { ...command, agent_type: 'general-purpose' }).startsWith(applies));
  });

  // A script that no event starts passes each test above.
  test(`${plugin}: hooks.json starts the hooks after a Bash call`, () => {
    const { hooks } = JSON.parse(readFileSync(join(PLUGINS, plugin, 'hooks/hooks.json'), 'utf8'));
    const started = (event, tool) =>
      hooks[event].filter(({ matcher }) => new RegExp(`^(${matcher})$`).test(tool)).flatMap((entry) => entry.hooks.map(({ command }) => command.replace(/^.*\/scripts\//, '')));
    const conventions = started('SessionStart', 'startup').filter((command) => command.startsWith('inject-matching-skills.mjs '));
    assert.ok(conventions.includes(`inject-matching-skills.mjs ${skill}`));
    for (const tool of ['Bash', 'Edit']) assert.deepEqual(started('PostToolUse', tool), [...conventions, 'lint-edited-file.mjs'], tool);
    assert.deepEqual(started('PostToolUse', 'Read'), conventions);
    assert.deepEqual(started('PostToolUseFailure', 'Bash'), conventions);
    assert.deepEqual(started('PostToolUseFailure', 'Edit'), []);
  });
}

test('the stack plugins keep the same modules for a Bash call and for skill frontmatter', () => {
  for (const name of ['bash-call.mjs', 'skill-frontmatter.mjs'])
    assert.equal(readFileSync(join(PLUGINS, 'mochi-python/scripts', name), 'utf8'), readFileSync(join(PLUGINS, 'mochi-react/scripts', name), 'utf8'), name);
});

// A linter that logs the files it gets, one line for each run, then runs `body`.
const fakeLinter = (path, body) => write(path, `#!/bin/bash\nfor a in "$@"; do case "$a" in *.ts|*.py) printf '%s ' "$(basename "$a")";; esac; done >> lint.log\necho >> lint.log\n${body}\n`, 0o755);

for (const { plugin, repo, pkg, second, linter, config, label, ext } of [
  { plugin: 'mochi-react', repo: reactRepo, pkg: 'packages/web', second: 'packages/admin', linter: 'node_modules/.bin/eslint', config: 'eslint.config.mjs', label: 'ESLint', ext: 'ts' },
  { plugin: 'mochi-python', repo: pythonMonorepo, pkg: 'services/shipping', second: 'services/billing', linter: '.venv/bin/ruff', config: 'ruff.toml', label: 'Ruff', ext: 'py' },
]) {
  const lint = (input) => hook(plugin, 'lint-edited-file.mjs', input);
  const setUp = () => {
    const dir = repo();
    const manifest = plugin === 'mochi-react' ? 'package.json' : 'pyproject.toml';
    write(join(dir, second, manifest), readFileSync(join(dir, pkg, manifest), 'utf8'));
    for (const name of [pkg, second]) write(join(dir, name, config), '');
    const file = (name, base) => {
      const path = join(dir, name, `${base}.${ext}`);
      write(path, '');
      return path;
    };
    return { dir, file };
  };

  test(`${plugin} lint: the files that a Bash call changed go to the linter in one run, without the deleted one, and a problem blocks`, () => {
    const { dir, file } = setUp();
    fakeLinter(join(dir, pkg, linter), 'echo "1 problem"; exit 1');
    const gone = join(dir, pkg, `gone.${ext}`);
    const changed = [file(pkg, 'one'), gone, file(pkg, 'two'), join(dir, pkg, 'notes.md')];
    const result = lint(bash(dir, 'sed -i "" s/a/b/ *', { changed, deleted: [gone] }));
    assert.equal(result.status, 2);
    assert.match(result.stderr, new RegExp(`^${label} still reports problems in 2 files in .*${pkg} after --fix:\\n1 problem`));
    assert.deepEqual(lines(join(dir, pkg, 'lint.log')).map((line) => line.trim()), [`one.${ext} two.${ext}`]);
  });

  test(`${plugin} lint: each package gets its own run, and a crash in one does not hide the problem in the other`, () => {
    const { dir, file } = setUp();
    fakeLinter(join(dir, pkg, linter), 'echo "broken config" >&2; exit 2');
    fakeLinter(join(dir, second, linter), 'echo "1 problem"; exit 1');
    const input = bash(dir, 'make format', { changed: [file(pkg, 'one'), file(second, 'two')] });
    const both = lint(input);
    assert.equal(both.status, 2);
    assert.match(both.stderr, new RegExp(`${label} still reports problems in .*two\\.${ext} after --fix:\\n1 problem`));
    assert.match(both.stderr, new RegExp(`${label} could not run on .*one\\.${ext}: broken config`));
    fakeLinter(join(dir, second, linter), 'exit 0');
    const crash = lint(input);
    assert.equal(crash.status, 0);
    assert.match(JSON.parse(crash.stdout).hookSpecificOutput.additionalContext, new RegExp(`^${label} could not run on .*one\\.${ext}: broken config$`));
    assert.equal(lines(join(dir, second, 'lint.log')).length, 2);
  });

  test(`${plugin} lint: a Bash call without a list of changed files is silent, and one with a list is not`, () => {
    const { dir, file } = setUp();
    fakeLinter(join(dir, pkg, linter), 'exit 1');
    const path = file(pkg, 'one');
    for (const tool_response of [undefined, {}, { bashEditDiff: { unavailable: true } }, { bashEditDiff: { changedFiles: path } }])
      assert.deepEqual(lint({ ...bash(dir, `echo > ${path}`), tool_response }), { status: 0, stdout: '', stderr: '' });
    assert.equal(lint(bash(dir, `echo > ${path}`, { changed: [path] })).status, 2);
  });
}

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, scaffold, sh, tempDir } from './eval-fixture.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/skills/review/scripts/prove-test.mjs', import.meta.url));
const SOURCE = 'src/range.mjs';
const TEST = ['--', process.execPath, '--test', 'src/range.test.mjs'];
const CHECK = '    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;\n';

// The proof case's fixture, and a mutant of its source file in $TMPDIR.
const setUp = (edit) => {
  const dir = scaffold('review-proves-a-test-that-cannot-fail');
  const original = readFileSync(join(dir, SOURCE), 'utf8');
  assert.ok(original.includes(CHECK));
  const mutant = join(tempDir('prove-test-mutant-'), 'range.mjs');
  writeFileSync(mutant, edit(original));
  return { dir, original, mutant };
};
// PWD as a shell sets it: the folder as it was named, which on macOS is
// not its real path ($TMPDIR is under /var, a link to /private/var).
const prove = (dir, args, cwd = dir) => {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env: { ...ENV, PWD: cwd } });
  return { ...result, json: result.status === 0 ? JSON.parse(result.stdout) : undefined };
};
const unchanged = (dir, original) => assert.equal(readFileSync(join(dir, SOURCE), 'utf8'), original, 'the source file was never written');
const proveAsync = (dir, args) =>
  new Promise((done) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { cwd: dir, env: ENV });
    let stdout = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.on('exit', (status) => done({ status, json: status === 0 ? JSON.parse(stdout) : undefined }));
  });

test('a test that still passes with the guard removed confirms the finding', () => {
  const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
  const { json } = prove(dir, [SOURCE, mutant, ...TEST]);
  assert.equal(json.before, 'pass');
  assert.equal(json.after, 'pass');
  assert.equal(json.restored, true);
  unchanged(dir, original);
});

test('a mutant in the verifier\'s step folder, inside the project, proves it too', () => {
  const { dir, original } = setUp((text) => text);
  // The verifier writes its mutant into its step folder, below the
  // project's git-ignored .mochi/, which the copy leaves out.
  const folder = join(dir, '.mochi/runs/range-r1/01-verifier');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(dir, '.mochi/.gitignore'), '*\n');
  writeFileSync(join(folder, 'mutant.txt'), original.replace(CHECK, ''));
  const { json } = prove(dir, [SOURCE, join(folder, 'mutant.txt'), ...TEST]);
  assert.equal(json.before, 'pass');
  assert.equal(json.after, 'pass');
  unchanged(dir, original);
});

test('a test that fails on the mutant gives the failure and its output', () => {
  const { dir, original, mutant } = setUp((text) => text.replace('return null;\n    return', 'return null;\n    throw new Error("planted");\n    return'));
  const { json } = prove(dir, [SOURCE, mutant, ...TEST]);
  assert.equal(json.before, 'pass');
  assert.equal(json.after, 'fail');
  assert.ok(json.exit > 0, String(json.exit));
  assert.match(json.output, /planted/);
  unchanged(dir, original);
});

test('tests that fail before the change skip the proof and leave the file alone', () => {
  const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
  writeFileSync(join(dir, 'src/range.test.mjs'), 'import { test } from "node:test";\ntest("broken", () => { throw new Error("red"); });\n');
  const { json } = prove(dir, [SOURCE, mutant, ...TEST]);
  assert.equal(json.before, 'fail');
  assert.equal(json.after, null);
  unchanged(dir, original);
});

test('a run that prints more than 40 lines keeps the last 40, after a line that counts the lines cut', () => {
  const { dir, mutant } = setUp((text) => text.replace(CHECK, ''));
  writeFileSync(join(dir, 'src/range.test.mjs'), 'for (let n = 1; n <= 100; n += 1) console.log(`line ${n}`);\nthrow new Error("red");\n');
  const { json } = prove(dir, [SOURCE, mutant, ...TEST]);
  const [note, ...kept] = json.output.split('\n');
  assert.match(note, /^\[\d+ earlier lines cut\]$/);
  assert.equal(kept.length, 40);
});

// A mutant that writes the pid of the test process, then hangs.
const hang = (pidFile) => (text) => `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nwhile (true) {}\n${text}`;
// The test process is gone: the script stopped the whole tree, not only
// the runner it started.
const gone = async (pidFile) => {
  const pid = Number(readFileSync(pidFile, 'utf8'));
  for (let tries = 0; tries < 50; tries++) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') return;
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  process.kill(pid, 'SIGKILL');
  assert.fail(`test process ${pid} still runs`);
};

test('a mutant that hangs times out, the tests stop, and the file is restored', async () => {
  const pidFile = join(tempDir('prove-test-pid-'), 'pid');
  const { dir, original, mutant } = setUp(hang(pidFile));
  const { json } = prove(dir, [SOURCE, mutant, '--timeout', '3', ...TEST]);
  assert.equal(json.after, 'timeout');
  assert.equal(json.restored, true);
  unchanged(dir, original);
  await gone(pidFile);
});

test('a proof stopped by a signal stops the tests and restores the file', async () => {
  const pidFile = join(tempDir('prove-test-pid-'), 'pid');
  const { dir, original, mutant } = setUp(hang(pidFile));
  const child = spawn(process.execPath, [SCRIPT, SOURCE, mutant, '--timeout', '60', ...TEST], { cwd: dir, env: ENV });
  let stderr = '';
  let killed = false;
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
    // The script names its scratch copy once the mutant is in it; the test
    // process writes its pid once it runs the mutant. While it runs, the
    // project still has the source.
    if (!killed && /scratch copy /.test(stderr)) {
      killed = true;
      const wait = setInterval(() => {
        if (!existsSync(pidFile)) return;
        clearInterval(wait);
        unchanged(dir, original);
        child.kill('SIGTERM');
      }, 100);
    }
  });
  const code = await new Promise((resolve) => child.on('exit', (c, signal) => resolve(c ?? signal)));
  assert.ok(killed, stderr);
  assert.notEqual(code, 0);
  unchanged(dir, original);
  await gone(pidFile);
});

test('a command that does not start gives error, and the proof is skipped', () => {
  const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
  const { json } = prove(dir, [SOURCE, mutant, '--', 'no-such-test-runner']);
  assert.equal(json.before, 'error');
  assert.equal(json.after, null);
  assert.match(json.output, /ENOENT/);
  unchanged(dir, original);
});

test('wrong arguments exit 2 and change nothing', () => {
  const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
  assert.equal(prove(dir, [SOURCE, mutant]).status, 2, 'no test command');
  const same = prove(dir, [SOURCE, SOURCE, ...TEST]);
  assert.equal(same.status, 2);
  assert.match(same.stderr, /is the source file/);
  assert.equal(prove(dir, ['src/missing.mjs', mutant, ...TEST]).status, 2, 'no such source');
  assert.equal(prove(dir, [SOURCE, join(dir, 'nope.mjs'), ...TEST]).status, 2, 'no such mutant');
  writeFileSync(mutant, original);
  assert.equal(prove(dir, [SOURCE, mutant, ...TEST]).status, 2, 'the mutant changes nothing');
  unchanged(dir, original);
});

test('three proofs of one source at the same time each prove it, and the source is never written', async () => {
  const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
  const runs = await Promise.all([1, 2, 3].map(() => proveAsync(dir, [SOURCE, mutant, ...TEST])));
  for (const { status, json } of runs) {
    assert.equal(status, 0);
    assert.equal(json.before, 'pass');
    assert.equal(json.after, 'pass');
  }
  unchanged(dir, original);
});

test('a proof killed with SIGKILL leaves the project as it was', async () => {
  const pidFile = join(tempDir('prove-test-pid-'), 'pid');
  const { dir, original, mutant } = setUp(hang(pidFile));
  const child = spawn(process.execPath, [SCRIPT, SOURCE, mutant, '--timeout', '60', ...TEST], { cwd: dir, env: ENV });
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  await new Promise((done) => {
    const wait = setInterval(() => {
      if (!existsSync(pidFile)) return;
      clearInterval(wait);
      child.kill('SIGKILL');
      done();
    }, 100);
  });
  await new Promise((done) => child.on('exit', done));
  unchanged(dir, original);
  process.kill(Number(readFileSync(pidFile, 'utf8')), 'SIGKILL');
  // A SIGKILL can't clean up: the copy it named stays, so remove it here.
  const copy = stderr.match(/scratch copy (\S+?)\.?$/m)?.[1];
  assert.ok(copy, stderr);
  rmSync(copy, { recursive: true, force: true });
});

test('the copy has the uncommitted work, leaves out a deleted file, and keeps a tracked symlink', () => {
  const { dir, mutant } = setUp((text) => text.replace(CHECK, ''));
  sh(dir, 'ln -s range.mjs src/alias.mjs && git add src/alias.mjs && git commit -q -m alias && echo note > src/new.txt && git rm -q --cached CLAUDE.md && git commit -q -m x && git checkout -q HEAD~1 -- CLAUDE.md && rm CLAUDE.md');
  const check = 'const fs = require("node:fs"); process.exit(fs.lstatSync("src/alias.mjs").isSymbolicLink() && fs.existsSync("src/new.txt") && !fs.existsSync("CLAUDE.md") ? 0 : 1);';
  const { json } = prove(dir, [SOURCE, mutant, '--', process.execPath, '-e', check]);
  assert.equal(json.before, 'pass', json.output);
});

test('the tests run with UV_NO_SYNC=1', () => {
  const { dir, mutant } = setUp((text) => text.replace(CHECK, ''));
  const { json } = prove(dir, [SOURCE, mutant, '--', process.execPath, '-e', 'process.exit(process.env.UV_NO_SYNC === "1" ? 0 : 1)']);
  assert.equal(json.before, 'pass');
});

// Each way the dependencies can load the real source instead of the copy.
const links = {
  'a workspace package in node_modules': (dir) => {
    mkdirSync(join(dir, 'packages/prices'), { recursive: true });
    mkdirSync(join(dir, 'node_modules'));
    symlinkSync('../packages/prices', join(dir, 'node_modules/prices'));
  },
  'a scoped workspace package in node_modules': (dir) => {
    mkdirSync(join(dir, 'packages/prices'), { recursive: true });
    mkdirSync(join(dir, 'node_modules/@shop'), { recursive: true });
    symlinkSync('../../packages/prices', join(dir, 'node_modules/@shop/prices'));
  },
  'a .pth file that names the project': (dir) => {
    const site = join(dir, '.venv/lib/python3.12/site-packages');
    mkdirSync(site, { recursive: true });
    writeFileSync(join(site, '_shop.pth'), `${realpathSync(dir)}/src\n`);
  },
  'an __editable__ finder that names the project': (dir) => {
    const site = join(dir, '.venv/lib/python3.12/site-packages');
    mkdirSync(site, { recursive: true });
    writeFileSync(join(site, '__editable___shop_0_1_finder.py'), `MAPPING = {'shop': '${realpathSync(dir)}/src/shop'}\n`);
  },
  'a direct_url.json of an editable install': (dir) => {
    const info = join(dir, 'venv/lib/python3.12/site-packages/shop-0.1.dist-info');
    mkdirSync(info, { recursive: true });
    writeFileSync(join(info, 'direct_url.json'), JSON.stringify({ url: 'file:///somewhere/shop', dir_info: { editable: true } }));
  },
};
for (const [name, make] of Object.entries(links)) {
  test(`${name} is refused before any run`, () => {
    const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
    sh(dir, 'printf "node_modules/\\n.venv/\\nvenv/\\n" >> .git/info/exclude');
    make(dir);
    const { status, stderr } = prove(dir, [SOURCE, mutant, ...TEST]);
    assert.equal(status, 1);
    assert.match(stderr, /Dependencies link back to the project: \S+.*proves nothing/);
    unchanged(dir, original);
  });
}

test('a dependency folder that does not link back is linked into the copy, and the proof runs', () => {
  const { dir, mutant } = setUp((text) => text.replace(CHECK, ''));
  sh(dir, 'printf "node_modules/\\n" >> .git/info/exclude');
  mkdirSync(join(dir, 'node_modules/left-pad'), { recursive: true });
  writeFileSync(join(dir, 'node_modules/left-pad/index.js'), 'module.exports = 1;\n');
  const check = 'process.exit(require("node:fs").existsSync("node_modules/left-pad/index.js") ? 0 : 1)';
  const { json } = prove(dir, [SOURCE, mutant, '--', process.execPath, '-e', check]);
  assert.equal(json.before, 'pass');
});

test('a test command that names a path inside the project by its absolute path is refused', () => {
  const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
  const { status, stderr } = prove(dir, [SOURCE, mutant, '--', process.execPath, '--test', join(dir, 'src/range.test.mjs')]);
  assert.equal(status, 1);
  assert.match(stderr, /names a path inside the project/);
  unchanged(dir, original);
});

test('a source inside a linked dependency folder is refused, and the real one is never written', () => {
  const { dir, mutant } = setUp((text) => text.replace(CHECK, ''));
  sh(dir, 'printf "node_modules/\\n" >> .git/info/exclude');
  mkdirSync(join(dir, 'node_modules/price-format'), { recursive: true });
  writeFileSync(join(dir, 'node_modules/price-format/index.mjs'), 'export const format = (n) => `${n} EUR`;\n');
  const { status, stderr } = prove(dir, ['node_modules/price-format/index.mjs', mutant, ...TEST]);
  assert.equal(status, 1);
  assert.match(stderr, /not a file of the project that git lists/);
  assert.equal(readFileSync(join(dir, 'node_modules/price-format/index.mjs'), 'utf8'), 'export const format = (n) => `${n} EUR`;\n');
});

test('a run from inside a linked dependency folder is refused', () => {
  const { dir, mutant } = setUp((text) => text.replace(CHECK, ''));
  sh(dir, 'printf "node_modules/\\n" >> .git/info/exclude');
  mkdirSync(join(dir, 'node_modules/price-format'), { recursive: true });
  const { status, stderr } = prove(dir, [join(dir, SOURCE), mutant, ...TEST], join(dir, 'node_modules/price-format'));
  assert.equal(status, 1);
  assert.match(stderr, /not inside the copy/);
});

test('a pnpm store link in node_modules is a dependency, not a link back', () => {
  const { dir, mutant } = setUp((text) => text.replace(CHECK, ''));
  sh(dir, 'printf "node_modules/\\n" >> .git/info/exclude');
  mkdirSync(join(dir, 'node_modules/.pnpm/left-pad@1.3.0/node_modules/left-pad'), { recursive: true });
  symlinkSync('.pnpm/left-pad@1.3.0/node_modules/left-pad', join(dir, 'node_modules/left-pad'));
  const { json } = prove(dir, [SOURCE, mutant, ...TEST]);
  assert.equal(json.before, 'pass');
  assert.equal(json.after, 'pass');
});

test('the project named by another spelling of its path is still a link back', () => {
  const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
  // A second spelling of the project's path, on any system: a link to it,
  // entered as the current folder (PWD), as a shell does.
  const alias = join(tempDir('prove-test-alias-'), 'shop');
  symlinkSync(realpathSync(dir), alias);
  assert.notEqual(alias, realpathSync(dir));
  sh(dir, 'printf ".venv/\\n" >> .git/info/exclude');
  const site = join(dir, '.venv/lib/python3.12/site-packages');
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, '_shop.pth'), `${alias}/src\n`);
  const pth = prove(dir, [SOURCE, mutant, ...TEST], alias);
  assert.equal(pth.status, 1);
  assert.match(pth.stderr, /Dependencies link back to the project/);
  rmSync(join(dir, '.venv'), { recursive: true });
  const cd = prove(dir, [SOURCE, mutant, '--', 'sh', '-c', `cd ${alias} && node --test src/range.test.mjs`], alias);
  assert.equal(cd.status, 1);
  assert.match(cd.stderr, /names a path inside the project/);
  const flag = prove(dir, [SOURCE, mutant, '--', process.execPath, `--test-rootdir=${alias}/src`, '--test', 'src/range.test.mjs'], alias);
  assert.equal(flag.status, 1, 'a path inside a flag');
  unchanged(dir, original);
});

test('a link that reaches the project through a later link is a link back', () => {
  const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
  // z-root points at the folder above the project, which is not the
  // project; a-docs, copied first, goes through it into the project, and
  // dangles while it is made.
  const real = realpathSync(dir);
  symlinkSync(`z-root/${basename(real)}/src`, join(dir, 'a-docs'));
  symlinkSync(`${'../'.repeat(30)}${dirname(real).replace(/^\//, '')}`, join(dir, 'z-root'));
  sh(dir, 'git add a-docs z-root && git commit -q -m links');
  const { status, stderr } = prove(dir, [SOURCE, mutant, ...TEST]);
  assert.equal(status, 1);
  assert.match(stderr, /Dependencies link back to the project: a-docs/);
  unchanged(dir, original);
});

test('a tracked absolute symlink into the project is a link back', () => {
  const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
  symlinkSync(join(realpathSync(dir), 'src'), join(dir, 'lib'));
  sh(dir, 'git add lib && git commit -q -m lib');
  const { status, stderr } = prove(dir, [SOURCE, mutant, ...TEST]);
  assert.equal(status, 1);
  assert.match(stderr, /Dependencies link back to the project: lib/);
  unchanged(dir, original);
});

test('an executable test script keeps its mode in the copy', () => {
  const { dir, mutant } = setUp((text) => text.replace(CHECK, ''));
  writeFileSync(join(dir, 'run-tests.sh'), '#!/bin/sh\nexec node --test src/range.test.mjs\n');
  sh(dir, 'chmod 755 run-tests.sh');
  const { json } = prove(dir, [SOURCE, mutant, '--', './run-tests.sh']);
  assert.equal(json.before, 'pass', json.output);
  assert.equal(json.after, 'pass');
});

test('a tracked relative link that climbs out of the copy and back into the project is a link back', () => {
  const { dir, original, mutant } = setUp((text) => text.replace(CHECK, ''));
  // The copy is a sibling of the project in $TMPDIR, so ../<project>/src
  // reaches the real files from the copy.
  symlinkSync(`../${basename(realpathSync(dir))}/src`, join(dir, 'lib'));
  sh(dir, 'git add lib && git commit -q -m lib');
  const { status, stderr } = prove(dir, [SOURCE, mutant, ...TEST]);
  assert.equal(status, 1);
  assert.match(stderr, /Dependencies link back to the project: lib/);
  unchanged(dir, original);
});

test('a folder entered through a link gives no wrong spelling of the project', () => {
  const { dir, mutant } = setUp((text) => text.replace(CHECK, ''));
  const outside = tempDir('prove-test-view-');
  const view = join(outside, 'view');
  symlinkSync(join(realpathSync(dir), 'src'), view);
  // With the bug, PWD minus "src" gave <outside>/v, a prefix of this
  // argument, which is not in the project.
  const tool = join(outside, 'vendor-tool');
  const { json, stderr } = prove(dir, [join(dir, SOURCE), mutant, '--', process.execPath, '-e', 'process.exit(0)', tool], view);
  assert.ok(json, stderr);
  assert.equal(json.before, 'pass');
});

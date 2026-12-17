// The verifier's proof that a test cannot fail. It copies the project into
// a scratch folder, runs the tests there, puts the mutant in place of the
// source file in that copy, runs them again, and removes the copy: also on
// a timeout, a test crash, or SIGINT, SIGTERM or SIGHUP. It never writes a
// file in the project, so any number of proofs can run at the same time.
//
//   node prove-test.mjs <source> <mutant> [--timeout <seconds>] -- <test command...>
//
// <mutant> is a copy of <source> with the change the finding names. The
// test command runs as given, with no shell, from the same folder of the
// copy as the current folder is of the project: wrap shell syntax as
// `-- sh -c '<command>'`. Each run has a deadline of 45 s, so both runs end
// before a 2-minute tool timeout. The tests run with UV_NO_SYNC=1, so
// `uv run` never re-syncs an environment.
//
// The copy holds the files `git ls-files -co --exclude-standard` lists
// (uncommitted work included; a deleted file left out; a tracked symlink
// kept as a symlink). Each ignored top-level dependency folder
// (node_modules, .venv, venv, vendor) is linked, not copied. A test that
// writes into one of those folders (a cache, a build) writes into the real
// one. The script refuses, before any run, when the dependencies link back
// to the project, because the real source would load instead of the
// mutant: a symlink in node_modules (or node_modules/@scope) that resolves
// inside the project, or an editable install of the project in a venv (a
// .pth or __editable__ file that names the project, or a direct_url.json
// with "editable"). It also refuses a test command that names a path
// inside the project by its absolute path.
//
// Prints one JSON object:
//   before     pass, fail, timeout, or error (the command did not start):
//              the tests on the source as it is
//   after      the same on the mutant; null when before is not pass, as
//              the proof is skipped then
//   exitCode   the exit code of the run that output comes from, or null
//   restored   always true: the project was never written
//   output     the last 40 lines of the run on the mutant (of the run
//              before, when it did not pass), after a line that counts
//              the lines cut when the run printed more
// Wrong arguments exit 2; a refusal, or a copy that can't be made, exits 1
// with the reason. Both change nothing and prove nothing.
import { execFileSync, spawn } from 'node:child_process';
import {
  copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync,
  realpathSync, rmSync, symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';

const realOrNull = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
};
const usage = (problem) => {
  console.error(`${problem}\nUsage: prove-test.mjs <source> <mutant> [--timeout <seconds>] -- <test command...>`);
  process.exit(2);
};
const refuse = (reason) => {
  console.error(`${reason}: the proof proves nothing.`);
  process.exit(1);
};
const args = process.argv.slice(2);
const dashes = args.indexOf('--');
if (dashes === -1 || dashes === args.length - 1) usage('No test command.');
const command = args.slice(dashes + 1);
const options = args.slice(0, dashes);
let timeoutSeconds = 45;
const timeoutAt = options.indexOf('--timeout');
if (timeoutAt !== -1) {
  timeoutSeconds = Number(options[timeoutAt + 1]);
  if (!(timeoutSeconds > 0)) usage('--timeout takes a number of seconds.');
  options.splice(timeoutAt, 2);
}
if (options.length !== 2) usage('Give the source file and the mutant.');
const [source, mutant] = options;
if (!existsSync(source)) usage(`No file ${source}.`);
if (!existsSync(mutant)) usage(`No file ${mutant}.`);
if (realpathSync(source) === realpathSync(mutant)) usage('The mutant is the source file.');
if (readFileSync(source).equals(readFileSync(mutant))) usage('The mutant matches the source: nothing to prove.');

let root;
let given;
try {
  given = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  root = realpathSync(given);
} catch {
  refuse('Not inside a git repository');
}
const inside = (path) => path === root || path.startsWith(root + sep);
// Every spelling of the project's path that a file or an argument may use:
// the real one, git's, and the current folder's (/tmp and /private/tmp on
// macOS are one folder).
// PWD names the project only when it is this folder and ends with its path
// inside the project (a folder entered through a link does not).
const fromPwd = () => {
  const pwd = process.env.PWD;
  if (!pwd || realOrNull(pwd) !== realpathSync(process.cwd())) return null;
  const inner = relative(root, realpathSync(process.cwd()));
  if (!inner) return pwd.replace(/\/$/, '');
  return pwd.endsWith(`${sep}${inner}`) ? pwd.slice(0, -(inner.length + 1)) : null;
};
const spellings = [...new Set([root, given, fromPwd()])].filter((spelling) => spelling && spelling.length > 1);
const names = (text) => spellings.some((spelling) => text.includes(spelling));
if (!inside(realpathSync(source))) usage(`${source} is not inside the project ${root}.`);
const sourceAt = relative(root, realpathSync(source));
const here = relative(root, realpathSync(process.cwd()));
if (here.startsWith('..')) usage('Run it from inside the project.');

// A path inside the project, given whole, would run the real files.
for (const arg of command) {
  if (names(arg) || (isAbsolute(arg) && existsSync(arg) && inside(realpathSync(arg))))
    refuse(`The test command names a path inside the project (${arg}); give it relative to the current folder`);
}

const DEPENDENCIES = ['node_modules', '.venv', 'venv', 'vendor'];
// A dependency folder that links back to the project: the real source
// would load instead of the copy's.
const linksBack = () => {
  const modules = join(root, 'node_modules');
  if (existsSync(modules)) {
    const entries = readdirSync(modules).flatMap((name) =>
      name.startsWith('@') && lstatSync(join(modules, name)).isDirectory()
        ? readdirSync(join(modules, name)).map((inner) => join(modules, name, inner))
        : [join(modules, name)],
    );
    // A link into node_modules itself (pnpm's .pnpm store) is a dependency;
    // a link to anywhere else in the project is a workspace package.
    const store = realOrNull(modules);
    for (const entry of entries) {
      if (!lstatSync(entry).isSymbolicLink()) continue;
      const target = realOrNull(entry);
      if (target && inside(target) && !(target === store || target.startsWith(store + sep))) return relative(root, entry);
    }
  }
  for (const venv of ['.venv', 'venv']) {
    const lib = join(root, venv, 'lib');
    if (!existsSync(lib)) continue;
    for (const python of readdirSync(lib)) {
      const site = join(lib, python, 'site-packages');
      if (!existsSync(site)) continue;
      for (const name of readdirSync(site)) {
        const path = join(site, name);
        if (name.endsWith('.pth') || name.startsWith('__editable__')) {
          if (lstatSync(path).isFile() && names(readFileSync(path, 'utf8'))) return relative(root, path);
        } else if (name.endsWith('.dist-info') && existsSync(join(path, 'direct_url.json'))) {
          try {
            const direct = JSON.parse(readFileSync(join(path, 'direct_url.json'), 'utf8'));
            if (direct?.dir_info?.editable) return relative(root, join(path, 'direct_url.json'));
          } catch {}
        }
      }
    }
  }
  return null;
};
const back = linksBack();
if (back) refuse(`Dependencies link back to the project: ${back}`);

// The copy holds the files git lists; the source must be one of them, not a
// file in a linked dependency folder, which is the real one.
const listed = new Set(
  execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean),
);
if (!listed.has(sourceAt)) refuse(`${source} is not a file of the project that git lists (a dependency folder is linked, not copied)`);
class LinkBack extends Error {}

let scratch = null;
const cleanUp = () => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  scratch = null;
};
const makeCopy = () => {
  scratch = mkdtempSync(join(tmpdir(), 'prove-test-'));
  const links = [];
  for (const path of listed) {
    const from = join(root, path);
    const to = join(scratch, path);
    let stat;
    try {
      stat = lstatSync(from);
    } catch {
      continue; // listed, but deleted in the working tree
    }
    mkdirSync(dirname(to), { recursive: true });
    if (stat.isSymbolicLink()) {
      const link = readlinkSync(from);
      // A link into the project would reach the real files: an absolute one,
      // or a relative one that climbs out of the copy and back in.
      if (isAbsolute(link) && (names(link) || inside(realOrNull(link) ?? link))) throw new LinkBack(path);
      symlinkSync(link, to);
      links.push(path);
    }
    else if (stat.isDirectory()) cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    else copyFileSync(from, to); // keeps the mode, so a test script stays executable
  }
  // Once every link is in the copy: a link that reaches the project, also
  // through a later link (dangling while it was made), or by climbing out of
  // the copy and back in, would run the real files.
  for (const path of links) {
    const reached = realOrNull(join(scratch, path));
    if (reached && inside(reached)) throw new LinkBack(path);
  }
  for (const name of DEPENDENCIES) {
    if (existsSync(join(root, name)) && !existsSync(join(scratch, name))) symlinkSync(join(root, name), join(scratch, name));
  }
};

// Runs the tests in their own process group, so a timeout or a signal
// stops the whole tree (npm and the runner under it).
let running = null;
const stop = (child) => {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
};
const runTests = () =>
  new Promise((done) => {
    const child = spawn(command[0], command.slice(1), {
      cwd: join(scratch, here),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, UV_NO_SYNC: '1' },
    });
    running = child;
    let text = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => (text += chunk));
    }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      stop(child);
    }, timeoutSeconds * 1000);
    let startError = null;
    const finish = (exitCode) => {
      if (running !== child) return;
      clearTimeout(timer);
      running = null;
      const result = startError ? 'error' : timedOut ? 'timeout' : exitCode === 0 ? 'pass' : 'fail';
      if (startError) text += `\n${startError}`;
      const lines = text.trimEnd().split('\n');
      const note = lines.length > 40 ? `[${lines.length - 40} earlier lines cut]\n` : '';
      done({ result, exitCode: timedOut ? null : exitCode, output: `${note}${lines.slice(-40).join('\n')}` });
    };
    child.on('error', (error) => {
      startError = error.message;
      finish(null);
    });
    child.on('close', (code) => finish(code));
  });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (running) stop(running);
    cleanUp();
    console.error(`Stopped by ${signal}; the project was not changed.`);
    process.exit(1);
  });
}

try {
  makeCopy();
  // The folders the runs use must be in the copy, not reached through a
  // linked dependency folder.
  const top = realpathSync(scratch);
  for (const folder of [dirname(join(scratch, sourceAt)), join(scratch, here)]) {
    const real = realOrNull(folder);
    if (!real || !(real === top || real.startsWith(top + sep))) throw new Error(`${relative(scratch, folder) || '.'} is not inside the copy`);
  }
} catch (error) {
  cleanUp();
  if (error instanceof LinkBack) refuse(`Dependencies link back to the project: ${error.message}`);
  refuse(`The scratch copy could not be made (${error.message})`);
}
let report;
try {
  const before = await runTests();
  if (before.result !== 'pass') {
    report = { before: before.result, after: null, exitCode: before.exitCode, restored: true, output: before.output };
  } else {
    copyFileSync(mutant, join(scratch, sourceAt));
    console.error(`The mutant is in the scratch copy ${scratch}.`);
    const after = await runTests();
    report = { before: 'pass', after: after.result, exitCode: after.exitCode, restored: true, output: after.output };
  }
} finally {
  cleanUp();
}
console.log(JSON.stringify(report));

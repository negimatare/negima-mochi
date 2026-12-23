// Where the work stands, for the banner: at most two lines, the branch and
// the plan of that branch with its newest slice.
//
//   workStatus(cwd) -> ['Branch feat/store-returns', 'Plan   store-returns, slice 2 of 3']
//
// All of it is read locally: no gh, no fetch, and no lazy fetch of a partial
// clone. A part that cannot be read, or takes too long, is left out.
import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { planSize } from './plan-size.mjs';
import { hostileState } from './state-dirs.mjs';

const GIT = { timeout: 300, env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' } };

const orNull = (read) => {
  try {
    return read();
  } catch {
    return null;
  }
};

// The slice of the newest builder step that names one: a step of a review's
// fix round has none.
const sliceOf = (run) => {
  const steps = readdirSync(run).filter((name) => name.endsWith('-builder'));
  for (const step of steps.sort((a, b) => parseInt(b, 10) - parseInt(a, 10))) {
    const slice = orNull(() => JSON.parse(readFileSync(join(run, step, 'request.json'), 'utf8')).params.slice.n);
    if (Number.isInteger(slice)) return slice;
  }
  return null;
};

const planLine = (root, branch) => {
  const plans = join(root, '.mochi/plans');
  // A link that a repository brings can lead anywhere: not even list it.
  if ([join(root, '.mochi'), plans].some((path) => lstatSync(path).isSymbolicLink())) return null;
  const slugOf = (file) => file.slice('YYYYMMDD-'.length, -'.md'.length);
  // The build names the branch <type>/<slug>.
  const file = readdirSync(plans)
    .filter((name) => /^\d{8}-.+\.md$/.test(name) && (branch === slugOf(name) || branch.endsWith(`/${slugOf(name)}`)))
    .sort()
    .at(-1);
  if (!file || hostileState(root, '.mochi', '.mochi/plans', GIT)) return null;
  const slice = orNull(() => sliceOf(join(root, '.mochi/runs', file.slice(0, -'.md'.length))));
  const slices = orNull(() => planSize(readFileSync(join(plans, file), 'utf8')).slices);
  return `Plan   ${slugOf(file)}${slice && slice <= slices ? `, slice ${slice} of ${slices}` : ''}`;
};

export const workStatus = (cwd) => {
  const read = () => execFileSync('git', ['rev-parse', '--show-toplevel', '--symbolic-full-name', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], ...GIT });
  const [root, ref] = orNull(read)?.split('\n') ?? [];
  if (!ref?.startsWith('refs/heads/')) return [];
  const branch = ref.slice('refs/heads/'.length);
  return [`Branch ${branch}`, orNull(() => planLine(root, branch))].filter(Boolean);
};

// The git and gh calls of pr-stack.mjs, and the stops of its results. Every
// call runs with no prompt: stdin is ignored, git asks for no password and
// opens no editor, and gh asks nothing. Each call that a result rests on is
// kept as evidence, with its exit code.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { defaultBranches } from './default-branch.mjs';

export const QUIET = { GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true', GIT_MERGE_AUTOEDIT: 'no', GH_PROMPT_DISABLED: '1' };

// A result that is not DONE. status: NEEDS-INFO, ESCALATE or FAILED.
export class Stop extends Error {
  constructor(status, reason, { questions = [], kind = null, outputs = {} } = {}) {
    super(reason);
    Object.assign(this, { status, questions, kind, outputs });
  }
}
export const needsInfo = (question, outputs) => new Stop('NEEDS-INFO', question, { questions: [question], outputs });
export const escalate = (reason, outputs) => new Stop('ESCALATE', reason, { kind: 'needs-human', outputs });
export const failed = (reason, outputs) => new Stop('FAILED', reason, { outputs });

// The first line of a failed call's message.
const firstLine = (text) => String(text).trim().split('\n')[0];

export const context = (cwd) => {
  const evidence = [];
  const exec = (command, args, { record = true } = {}) => {
    const run = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...QUIET } });
    const missing = run.error?.code === 'ENOENT';
    const result = { code: run.error ? (missing ? 127 : 1) : run.status, out: (run.stdout ?? '').replace(/\s+$/, ''), err: missing ? `${command} is not installed` : String(run.stderr || run.error?.message || '').trim() };
    if (record) evidence.push({ command: [command, ...args].join(' '), exit: result.code });
    return result;
  };
  // git that must work: any failure stops with git's message.
  const git = (...args) => {
    const result = exec('git', args);
    if (result.code !== 0) throw failed(`git ${args.join(' ')}: ${firstLine(result.err || result.out)}`);
    return result.out;
  };
  const quiet = (...args) => exec('git', args, { record: false });
  const exists = (ref) => quiet('rev-parse', '--verify', '--quiet', `${ref}^{commit}`).code === 0;
  const sha = (ref) => quiet('rev-parse', '--verify', '--quiet', `${ref}^{commit}`).out || null;
  const count = (range) => Number(quiet('rev-list', '--count', range).out || 0);
  // Exit 0 is yes and 1 is no; any other exit is an error, never an answer.
  const isAncestor = (commit, ref) => {
    const result = quiet('merge-base', '--is-ancestor', commit, ref);
    if (result.code === 0) return true;
    if (result.code === 1) return false;
    throw failed(`git merge-base --is-ancestor ${commit} ${ref}: ${firstLine(result.err) || `exit ${result.code}`}`);
  };
  const current = () => quiet('symbolic-ref', '--short', '-q', 'HEAD').out || null;
  const upstream = (branch) => {
    const result = quiet('rev-parse', '--abbrev-ref', '--symbolic-full-name', `${branch}@{upstream}`);
    return result.code === 0 && result.out ? result.out : null;
  };
  // The upstream commits that the branch has no copy of, as "<hash>
  // <subject>": another person pushed them, and a rewrite plus a push would
  // delete them. Checked whenever the branch is behind, not only when it
  // has diverged.
  const lostOf = (branch) => {
    const up = upstream(branch);
    if (!up || count(`${branch}..${up}`) === 0) return [];
    return git('log', '--cherry-pick', '--right-only', '--no-merges', '--format=%h %s', `${branch}...${up}`).split('\n').filter(Boolean);
  };
  const gitPath = (name) => {
    const path = quiet('rev-parse', '--git-path', name).out;
    return isAbsolute(path) ? path : join(cwd, path);
  };
  // A rebase, merge, cherry-pick or revert that is not finished, or null.
  const inProgress = () =>
    [
      ['rebase-merge', 'a rebase'],
      ['rebase-apply', 'a rebase'],
      ['MERGE_HEAD', 'a merge'],
      ['CHERRY_PICK_HEAD', 'a cherry-pick'],
      ['REVERT_HEAD', 'a revert'],
    ].find(([name]) => existsSync(gitPath(name)))?.[1] ?? null;
  const branches = defaultBranches(cwd);

  // gh's reason for a failure, in one line.
  const ghReason = (result) => firstLine(result.err || result.out) || `exit ${result.code}`;
  let auth;
  const ghAuth = () => {
    if (auth === undefined) {
      const result = exec('gh', ['auth', 'status']);
      auth = result.code === 0 ? null : ghReason(result);
    }
    return auth;
  };
  // Whether the pull request of a branch is merged: true, false, or null
  // with the reason when gh cannot tell. A branch with no pull request is
  // not merged.
  const prOf = (branch) => {
    const authError = ghAuth();
    if (authError) return { merged: null, headRefOid: null, ghError: authError };
    const result = exec('gh', ['pr', 'view', branch, '--json', 'state,headRefOid']);
    if (result.code === 0) {
      const pr = JSON.parse(result.out);
      return { merged: pr.state === 'MERGED', headRefOid: pr.headRefOid ?? null, ghError: null };
    }
    if (/no pull requests? found/i.test(result.err)) return { merged: false, headRefOid: null, ghError: null };
    return { merged: null, headRefOid: null, ghError: ghReason(result) };
  };
  // The open pull requests, or { error }.
  const openPrs = () => {
    const authError = ghAuth();
    if (authError) return { error: authError };
    const result = exec('gh', ['pr', 'list', '--state', 'open', '--limit', '200', '--json', 'number,url,headRefName,baseRefName,author']);
    if (result.code !== 0) return { error: ghReason(result) };
    return { prs: JSON.parse(result.out) };
  };
  const ghUser = () => {
    const result = exec('gh', ['api', 'user', '--jq', '.login']);
    return result.code === 0 && result.out ? result.out : null;
  };
  // The local gh stack of the current branch, or null: gh stack missing, or
  // the branch in no local stack.
  const stackView = () => {
    const result = exec('gh', ['stack', 'view', '--json']);
    if (result.code !== 0) return null;
    try {
      const view = JSON.parse(result.out);
      return Array.isArray(view?.branches) ? view : null;
    } catch {
      return null;
    }
  };

  return { cwd, evidence, exec, git, quiet, exists, sha, count, isAncestor, current, upstream, lostOf, inProgress, defaultBranch: branches.integration, prOf, openPrs, ghUser, stackView, ghReason };
};

// The PR chain under a branch, from the bottom up to the branch: each open
// PR found by following baseRefName down until the default branch. Stops at
// a base with no open PR.
export const chainDown = (prs, branch, defaultBranch) => {
  const chain = [];
  const seen = new Set();
  let head = branch;
  while (head && head !== defaultBranch && !seen.has(head)) {
    seen.add(head);
    const pr = prs.find((candidate) => candidate.headRefName === head);
    if (!pr) break;
    chain.unshift(pr);
    head = pr.baseRefName;
  }
  return chain;
};

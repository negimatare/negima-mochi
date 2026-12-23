// Stacked pull requests, as code: the stacker role runs it for the pr,
// review and build skills, so that no model follows the git steps by hand.
// Each command prints one JSON result: { status, verdict, summary, outputs,
// questions, escalation }. DONE exits 0, NEEDS-INFO and ESCALATE exit 3,
// FAILED exits 1, and wrong arguments exit 2. It never pushes.
//
//   node pr-stack.mjs status --base <b> [--merged yes|no]
//   node pr-stack.mjs status --part <plan> [--merged yes|no]
//   node pr-stack.mjs restack --base <b> [--merged yes|no] [--base-tip <sha>] [--stash]
//   node pr-stack.mjs owner --base <b> [--merged yes|no] <path>:<line>...
//   node pr-stack.mjs create [<branch>...] [--link]
//   node pr-stack.mjs link [<PR URL>...]
//   node pr-stack.mjs --step <step folder>
//
// - status: whether the current branch must be restacked on its base: the
//   base's PR merged (`merged`, null when gh cannot tell, with `ghError`),
//   and `restack`, the reasons in this order: base-merged, base-gone
//   (origin/<base> is missing), base-moved, base-ahead (the local base has
//   commits that origin lacks), diverged (from its upstream). `lost`: the
//   upstream commits that the branch has no copy of. With --part, the part
//   header of a split plan instead ("Build after part <n> is merged" or
//   "Stacked on part <n>"): part n's branch, `pushed`, `merged`, and
//   `wait`, an event that the header also waits for.
// - restack: rebases the current branch, and the branches stacked above
//   it, onto the new base, through `gh stack rebase` when the branch is in a
//   local gh stack, else through git. It first refuses a dirty tracked tree,
//   an unfinished rebase or merge, and a branch that would lose a commit of
//   its upstream. It writes each branch's old tip to tips.json, and puts
//   every branch back on any failure. A conflict is ESCALATE, with the
//   files and their hunks in conflict.diff. `outputs.push` lists each
//   branch to push and how: fast-forward, lease or gh-stack.
// - owner: for each line, whether the part below (the base) added it: the
//   blamed commit is in origin/<base> or the local base, not in the default
//   branch, and the base's PR is not merged.
// - create: the branches, bottom to top, each holding the one below; a
//   missing top branch is created on the one below. Then the local gh stack
//   when gh stack works. --link also runs link.
// - link: `gh stack link` with PR URLs, never branch names, which it would
//   push. Without URLs, the open PRs under the current branch. A failure is
//   reported, not fatal.
// - --step: reads the stacker's request.json (params.command, the other
//   params, and the request's base), writes result.json in the folder, and
//   prints the role's one-line reply.
import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stop, chainDown, context, escalate, failed, needsInfo } from './pr-stack-lib.mjs';

const yesNo = (value) => (value === true || value === 'yes' || value === 'true' ? true : value === false || value === 'no' || value === 'false' ? false : null);

const onBranch = (ctx) => {
  const branch = ctx.current();
  if (!branch) throw failed('HEAD is detached: switch to the branch of the pull request first.');
  return branch;
};

const fetch = (ctx) => {
  if (ctx.quiet('remote', 'get-url', 'origin').code !== 0) return;
  const result = ctx.exec('git', ['fetch', '--quiet', 'origin']);
  if (result.code !== 0) throw failed(`git fetch: ${result.err.split('\n')[0]}`);
};

// The restack facts of a branch on its base.
const statusOf = (ctx, branch, base, given) => {
  const pr = ctx.prOf(base);
  const merged = given ?? pr.merged;
  const restack = [];
  if (merged) restack.push('base-merged');
  const remote = `refs/remotes/origin/${base}`;
  const pushed = ctx.exists(remote);
  if (!pushed) restack.push('base-gone');
  else {
    if (ctx.count(`${branch}..${remote}`) > 0) restack.push('base-moved');
    if (ctx.exists(`refs/heads/${base}`) && ctx.count(`${remote}..refs/heads/${base}`) > 0) restack.push('base-ahead');
  }
  const up = ctx.upstream(branch);
  if (up && ctx.count(`${up}..${branch}`) > 0 && ctx.count(`${branch}..${up}`) > 0) restack.push('diverged');
  return { branch, base, default: ctx.defaultBranch, merged, headRefOid: pr.headRefOid, ghError: given === null ? pr.ghError : null, pushed, restack, lost: ctx.lostOf(branch) };
};

const status = (ctx, { base, merged }) => {
  if (!base) throw failed('status needs --base, or --part.');
  fetch(ctx);
  const outputs = statusOf(ctx, onBranch(ctx), base, merged);
  const summary = outputs.restack.length ? `${outputs.branch} needs a restack on ${base}: ${outputs.restack.join(', ')}` : `${outputs.branch} is up to date with ${base}`;
  return { verdict: 'STATUS', summary, outputs };
};

// The part header under a split plan's title.
const HEADER = /Part (\d+) of (\d+) of (\S+?\.md)\.\s+(?:Build after part (\d+) is merged(?: and ([^,.]+?))?\s*[,.]|Stacked on part (\d+))/;

const partStatus = (ctx, { part, merged }) => {
  const root = ctx.git('rev-parse', '--show-toplevel');
  let text;
  try {
    text = readFileSync(resolve(ctx.cwd, part), 'utf8');
  } catch (error) {
    throw failed(`${part}: ${error.code === 'ENOENT' ? 'no such file' : error.message}`);
  }
  const match = text.replace(/\s+/g, ' ').match(HEADER);
  if (!match) return { verdict: 'STATUS', summary: `${part} waits for no other part`, outputs: { part, order: null, after: null, branch: null, pushed: null, merged: null, ghError: null, wait: null } };
  const [, , , index, afterN, wait, stackedN] = match;
  const order = afterN ? 'after' : 'stacked';
  const n = Number(afterN ?? stackedN);
  // Part n's plan file: from the index's numbered list, else next to it.
  let file = null;
  try {
    file = readFileSync(join(root, index), 'utf8').match(new RegExp(`^\\s*${n}\\.\\s+(\\S+\\.md)\\b`, 'm'))?.[1] ?? null;
  } catch {}
  if (!file) {
    const stem = basename(index, '.md');
    const dir = join(root, dirname(index));
    const found = (() => {
      try {
        return readdirSync(dir).filter((name) => name.startsWith(`${stem}-${n}-`) && name.endsWith('.md'));
      } catch {
        return [];
      }
    })();
    if (found.length === 1) file = join(dirname(index), found[0]);
  }
  if (!file) throw needsInfo(`Which plan is part ${n} of ${index}? Neither the index nor its folder names it.`, { part, order, after: n });
  // Its branch ends in the part's file name after the date.
  const slug = basename(file, '.md').replace(/^\d{8}-/, '');
  fetch(ctx);
  const names = [
    ...new Set(
      ctx
        .git('for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes/origin')
        .split('\n')
        .filter(Boolean)
        .map((ref) => ref.replace(/^refs\/heads\//, '').replace(/^refs\/remotes\/origin\//, ''))
        .filter((name) => name === slug || name.endsWith(`/${slug}`)),
    ),
  ];
  if (names.length > 1) throw needsInfo(`Which branch is part ${n}: ${names.join(' or ')}?`, { part, order, after: n });
  const branch = names[0] ?? null;
  const pr = branch ? ctx.prOf(branch) : { merged: null, ghError: `no branch ends in ${slug}` };
  const outputs = { part, order, after: n, branch, pushed: branch ? ctx.exists(`refs/remotes/origin/${branch}`) : false, merged: merged ?? pr.merged, ghError: merged === null ? pr.ghError : null, wait: wait?.trim() ?? null };
  return { verdict: 'STATUS', summary: `part ${n} (${branch ?? 'no branch'}): ${outputs.merged === null ? 'merge unknown' : outputs.merged ? 'merged' : 'not merged'}, ${outputs.pushed ? 'pushed' : 'not pushed'}`, outputs };
};

// The branches stacked above a branch, from the open PRs: the one PR whose
// base is the branch, then the one whose base is that PR's branch, and so
// on. Each must be local, hold the old tip of the branch below it, and be
// the gh user's own PR. Anything else goes to skipped, and the chain stops.
const aboveOf = (ctx, branch, tips) => {
  const { prs, error } = ctx.openPrs();
  if (error) return { above: [], skipped: [], aboveError: `gh cannot list the pull requests above ${branch}: ${error}` };
  const user = ctx.ghUser();
  const above = [];
  const skipped = [];
  let below = branch;
  for (;;) {
    const on = prs.filter((pr) => pr.baseRefName === below);
    if (!on.length) break;
    if (on.length > 1) {
      skipped.push(...on.map((pr) => ({ branch: pr.headRefName, reason: `${on.length} pull requests target ${below}` })));
      break;
    }
    const [{ headRefName: head, author }] = on;
    const tip = ctx.sha(`refs/heads/${head}`);
    let reason = null;
    if (above.includes(head) || head === branch) reason = 'it is already in the stack';
    else if (!tip) reason = 'it is not a local branch';
    else if (!user || author?.login !== user) reason = `its pull request is by ${author?.login ?? 'an unknown author'}, not by ${user ?? 'the gh user'}`;
    else if (!ctx.isAncestor(tips[below], tip)) reason = `it does not hold the old tip of ${below}`;
    if (reason) {
      skipped.push({ branch: head, reason });
      break;
    }
    tips[head] = tip;
    above.push(head);
    below = head;
  }
  return { above, skipped, aboveError: null };
};

// The branches checked out in the other worktrees: [{ path, branch }].
const worktreesOf = (ctx) => {
  const here = realpathSync(ctx.git('rev-parse', '--show-toplevel'));
  return ctx
    .git('worktree', 'list', '--porcelain')
    .split('\n\n')
    .map((entry) => ({ path: entry.match(/^worktree (.+)$/m)?.[1], branch: entry.match(/^branch refs\/heads\/(.+)$/m)?.[1] }))
    .filter(({ path, branch }) => path && branch && (() => {
      try {
        return realpathSync(path) !== here;
      } catch {
        return true;
      }
    })());
};

// Puts every branch back on its old tip, after any failure. An abort can
// fail itself, for example on an untracked file in the way: then the rebase
// is dropped with --quit, which moves no branch, and the start branch is
// checked out by force. The tree was clean at the start, so only the
// rebase's own changes are lost. Returns what it could not put back.
const restore = (ctx, saved, via) => {
  // gh stack keeps its own recovery state: abort it after any failed gh
  // stack rebase, and ignore an exit for "nothing to abort".
  if (via === 'gh-stack' && saved.ghRebase) ctx.exec('gh', ['stack', 'rebase', '--abort']);
  if (ctx.inProgress() === 'a rebase') ctx.exec('git', ['rebase', '--abort']);
  if (ctx.inProgress() === 'a rebase') ctx.exec('git', ['rebase', '--quit']);
  if (ctx.current() !== saved.start && ctx.exec('git', ['switch', '--quiet', saved.start]).code !== 0) ctx.exec('git', ['checkout', '--quiet', '--force', saved.start]);
  for (const [branch, tip] of Object.entries(saved.tips)) {
    const now = ctx.sha(`refs/heads/${branch}`);
    if (!now || now === tip) continue;
    if (branch === ctx.current()) ctx.exec('git', ['reset', '--quiet', '--hard', tip]);
    else ctx.exec('git', ['update-ref', `refs/heads/${branch}`, tip, now]);
  }
  if (saved.stashed) ctx.exec('git', ['stash', 'pop', '--quiet']);
  const left = Object.entries(saved.tips)
    .filter(([branch, tip]) => ctx.sha(`refs/heads/${branch}`) !== tip)
    .map(([branch]) => branch);
  if (ctx.current() !== saved.start) left.push(`HEAD (not on ${saved.start})`);
  return left;
};

// The stop after a restore: ESCALATE when the restore left something out.
const afterRestore = (ctx, saved, via, stop, tipsFile) => {
  const left = restore(ctx, saved, via);
  if (!left.length) return Object.assign(stop, { restored: true });
  return Object.assign(escalate(`${stop.message.replace(/ Every branch is back on its old tip\.$/, '')} Putting the branches back failed for ${left.join(', ')}: their old tips are in ${tipsFile}.`, stop.outputs), { restored: true });
};

const conflictOf = (ctx, branch, folder) => {
  const files = ctx.quiet('diff', '--name-only', '--diff-filter=U').out.split('\n').filter(Boolean);
  if (!files.length) return null;
  const diff = join(folder, 'conflict.diff');
  writeFileSync(diff, `${ctx.quiet('diff').out}\n`);
  return { branch, files, diff };
};

const restack = (ctx, { base, merged: given, stash, baseTip, folder }) => {
  if (!base) throw failed('restack needs --base.');
  const start = onBranch(ctx);
  const dirty = ctx.git('status', '--porcelain', '--untracked-files=no');
  if (dirty) throw escalate(`The tracked files have changes, so nothing was restacked. Commit them first:\n${dirty}`);
  const busy = ctx.inProgress();
  if (busy) throw escalate(`${busy} is not finished in this repository, so nothing was restacked. Finish or abort it first.`);
  fetch(ctx);
  const facts = statusOf(ctx, start, base, given);
  const outputs = { ...facts, via: null, onto: null, rebased: [], push: [], skipped: [], retarget: null };
  // gh cannot tell, and the default branch has commits that this branch
  // lacks: the base may be squash-merged with its branch still on origin.
  const behindDefault = ctx.exists(`refs/remotes/origin/${ctx.defaultBranch}`) && ctx.count(`${start}..origin/${ctx.defaultBranch}`) > 0;
  if (facts.merged === null && (facts.restack.length || behindDefault))
    throw needsInfo(`Is the pull request of ${base} merged? gh cannot tell (${facts.ghError}).${facts.restack.includes('base-gone') ? ` origin/${base} is gone, which makes a merge likely.` : ''}`, outputs);
  if (!facts.restack.length) {
    if (facts.lost.length) throw escalate(`${start}'s upstream has commits that ${start} lacks, so another person pushed to it: ${facts.lost.join('; ')}. Nothing was restacked.`, outputs);
    return { verdict: 'UP-TO-DATE', summary: `${start} is up to date with ${base}`, outputs };
  }
  if (facts.restack.includes('base-gone') && !facts.merged) throw needsInfo(`origin/${base} is gone, but its pull request is not merged. What is the base of ${start} now?`, outputs);

  const view = ctx.stackView();
  const via = view?.branches.some((entry) => entry.name === start) ? 'gh-stack' : 'git';
  const tips = { [start]: ctx.sha(`refs/heads/${start}`) };
  let above = [];
  if (via === 'gh-stack') for (const entry of view.branches.filter((entry) => !entry.isMerged)) tips[entry.name] = ctx.sha(`refs/heads/${entry.name}`);
  else {
    const found = aboveOf(ctx, start, tips);
    above = found.above;
    outputs.skipped = found.skipped;
    if (found.aboveError) outputs.aboveError = found.aboveError;
  }
  for (const [branch, tip] of Object.entries(tips)) if (!tip) delete tips[branch];

  // No branch that moves may lose a commit of its upstream.
  const lost = Object.keys(tips).flatMap((branch) => ctx.lostOf(branch).map((commit) => `${branch}: ${commit}`));
  if (lost.length) throw escalate(`A branch to restack has upstream commits that it lacks, so another person pushed to it: ${lost.join('; ')}. Nothing was restacked.`, { ...outputs, lost });
  // A branch checked out in another worktree is rebased there, where no
  // abort of this one reaches it.
  const elsewhere = worktreesOf(ctx).filter(({ branch }) => branch in tips);
  if (elsewhere.length)
    throw escalate(`${elsewhere.map(({ branch, path }) => `${branch} is checked out in the worktree ${path}`).join('; ')}. Nothing was restacked: switch that worktree to another branch first.`, outputs);

  // The git path's target, found before anything moves.
  let onto = null;
  let from = null;
  if (via === 'git') {
    if (facts.merged) {
      onto = `origin/${ctx.defaultBranch}`;
      if (!ctx.exists(`refs/remotes/${onto}`)) throw failed(`${onto} does not exist.`);
      from =
        [baseTip, facts.headRefOid].find((commit) => commit && ctx.exists(commit)) ??
        [`refs/remotes/origin/${base}`, `refs/heads/${base}`].filter((ref) => ctx.exists(ref)).map((ref) => ctx.quiet('merge-base', start, ref).out).find(Boolean);
      if (!from) throw needsInfo(`What was the last commit of ${base}? Neither gh, origin/${base} nor a local ${base} gives it.`, outputs);
    } else onto = facts.restack.includes('base-ahead') ? base : `origin/${base}`;
  }
  outputs.via = via;
  outputs.onto = onto;

  const untracked = ctx.quiet('status', '--porcelain', '--untracked-files=all').out.split('\n').filter((line) => line.startsWith('?? ')).map((line) => line.slice(3));
  if (via === 'gh-stack' && untracked.length && !stash)
    throw needsInfo(`gh stack rebase needs a tree without untracked files: ${untracked.join(', ')}. Stash them for the restack and put them back after?`, outputs);

  const saved = { start, tips, stashed: false };
  const out = folder ?? mkdtempSync(join(tmpdir(), 'pr-stack-'));
  writeFileSync(join(out, 'tips.json'), `${JSON.stringify(saved, null, 2)}\n`);
  try {
    if (via === 'gh-stack' && untracked.length) {
      ctx.git('stash', 'push', '--quiet', '--include-untracked', '-m', 'pr-stack restack');
      saved.stashed = true;
      writeFileSync(join(out, 'tips.json'), `${JSON.stringify(saved, null, 2)}\n`);
    }
    const steps =
      via === 'gh-stack'
        ? [{ branch: start, args: ['stack', 'rebase', ...(facts.restack.every((reason) => ['base-ahead', 'diverged'].includes(reason)) ? ['--no-trunk'] : [])], gh: true }]
        : [
            { branch: start, args: from ? ['rebase', '--no-update-refs', '--no-autostash', '--onto', onto, from, start] : ['rebase', '--no-update-refs', '--no-autostash', onto, start] },
            ...above.map((branch, index) => ({ branch, below: index ? above[index - 1] : start })),
          ];
    for (const step of steps) {
      const args = step.args ?? ['rebase', '--no-update-refs', '--no-autostash', '--onto', ctx.sha(`refs/heads/${step.below}`), tips[step.below], step.branch];
      if (step.gh) saved.ghRebase = true;
      const result = ctx.exec(step.gh ? 'gh' : 'git', args);
      if (result.code === 0) continue;
      const conflict = conflictOf(ctx, ctx.current() ?? step.branch, out);
      const stop = conflict
        ? escalate(`Restacking ${conflict.branch} conflicts in ${conflict.files.join(', ')}: the hunks are in ${conflict.diff}. Nothing was changed, and every branch is back on its old tip.`, { ...outputs, conflict })
        : failed(`${step.gh ? 'gh' : 'git'} ${args.join(' ')}: ${result.err.split('\n')[0] || `exit ${result.code}`}. Every branch is back on its old tip.`, outputs);
      throw afterRestore(ctx, saved, via, stop, join(out, 'tips.json'));
    }
    if (ctx.current() !== start) ctx.git('switch', '--quiet', start);
    if (saved.stashed) {
      ctx.git('stash', 'pop', '--quiet');
      saved.stashed = false;
    }
  } catch (error) {
    if (error.restored) throw error;
    throw afterRestore(ctx, saved, via, failed(`${error.message}. Every branch is back on its old tip.`, outputs), join(out, 'tips.json'));
  }

  // What moved, its commits on the new base, and how each one is pushed.
  const order = via === 'gh-stack' ? view.branches.filter((entry) => entry.name in tips).map((entry) => entry.name) : [start, ...above];
  const trunk = via === 'gh-stack' ? (ctx.exists(`refs/remotes/origin/${view.trunk}`) ? `origin/${view.trunk}` : view.trunk) : null;
  if (via === 'git' && facts.restack.includes('base-ahead') && !facts.merged) outputs.push.push({ branch: base, kind: 'fast-forward' });
  order.forEach((branch, index) => {
    const now = ctx.sha(`refs/heads/${branch}`);
    const newBase = index ? order[index - 1] : via === 'gh-stack' ? trunk : onto;
    const commits = ctx.git('log', '--oneline', '--no-decorate', `${newBase}..${branch}`).split('\n').filter(Boolean);
    const up = ctx.upstream(branch);
    if (now !== tips[branch]) outputs.rebased.push({ branch, from: tips[branch], to: now, onto: newBase, commits });
    if (!up || ctx.sha(up) !== now) outputs.push.push({ branch, kind: via === 'gh-stack' ? 'gh-stack' : 'lease', commits });
  });
  if (facts.merged) outputs.retarget = ctx.defaultBranch;
  const names = outputs.rebased.map((entry) => entry.branch);
  return { verdict: 'RESTACKED', summary: names.length ? `restacked ${names.join(', ')} through ${via}, nothing pushed` : `nothing to rebase; ${outputs.push.map((entry) => entry.branch).join(', ')} to push`, outputs };
};

const owner = (ctx, { base, merged: given, lines }) => {
  if (!base || !lines?.length) throw failed('owner needs --base and at least one <path>:<line>.');
  const pr = given === null ? ctx.prOf(base) : { merged: given, ghError: null };
  if (pr.merged === null) throw needsInfo(`Is the pull request of ${base} merged? gh cannot tell (${pr.ghError}), and the owner of a line depends on it.`);
  const inBase = [`refs/remotes/origin/${base}`, `refs/heads/${base}`].filter((ref) => ctx.exists(ref));
  const main = [`refs/remotes/origin/${ctx.defaultBranch}`, `refs/heads/${ctx.defaultBranch}`].find((ref) => ctx.exists(ref));
  const owners = lines.map((spec) => {
    const match = String(spec).match(/^(.+):(\d+)$/);
    if (!match) throw failed(`${spec}: give <path>:<line>.`);
    const [, path, line] = match;
    const commit = ctx.git('blame', '--porcelain', '-L', `${line},${line}`, '--', path).split(' ')[0];
    if (/^0+$/.test(commit)) return { path, line: Number(line), commit: null, owner: 'branch', why: 'not committed yet' };
    const fromBase = inBase.some((ref) => ctx.isAncestor(commit, ref));
    const fromDefault = main ? ctx.isAncestor(commit, main) : false;
    const why = !fromBase ? 'this branch added it' : fromDefault ? 'it comes from the default branch' : pr.merged ? `${base} is merged` : `${base} added it`;
    return { path, line: Number(line), commit: commit.slice(0, 12), owner: fromBase && !fromDefault && !pr.merged ? 'base' : 'branch', why };
  });
  const below = owners.filter((entry) => entry.owner === 'base').length;
  return { verdict: 'OWNED', summary: `${below} of ${owners.length} lines belong to ${base}`, outputs: { base, merged: pr.merged, owners } };
};

const URL_PATTERN = /^https:\/\/\S+\/pull\/\d+$/;

const link = (ctx, { urls }) => {
  let list = urls ?? [];
  if (!list.length) {
    const { prs, error } = ctx.openPrs();
    if (error) throw needsInfo(`Which pull requests make the stack, bottom to top? gh cannot list them (${error}).`);
    list = chainDown(prs, onBranch(ctx), ctx.defaultBranch).map((pr) => pr.url);
  }
  const bad = list.filter((url) => !URL_PATTERN.test(url));
  if (bad.length) throw failed(`link takes pull request URLs only, never branch names (link would push them): ${bad.join(', ')}`);
  if (list.length < 2) return { verdict: 'LINKED', summary: 'no stack to link: fewer than two pull requests', outputs: { urls: list, linked: false, error: 'fewer than two pull requests' } };
  const result = ctx.exec('gh', ['stack', 'link', ...list]);
  const error = result.code === 0 ? null : ctx.ghReason(result);
  return { verdict: 'LINKED', summary: error ? `gh stack link failed: ${error}` : `linked ${list.length} pull requests`, outputs: { urls: list, linked: !error, error } };
};

const create = (ctx, { branches, link: andLink }) => {
  const start = onBranch(ctx);
  let list = branches ?? [];
  if (!list.length) {
    const { prs, error } = ctx.openPrs();
    if (error) throw needsInfo(`Which branches make the stack, bottom to top? gh cannot list the pull requests (${error}).`);
    list = chainDown(prs, start, ctx.defaultBranch).map((pr) => pr.headRefName);
  }
  if (list.length < 2) throw needsInfo(`Which branches make the stack, bottom to top? Only ${list.join(', ') || 'none'} found.`);
  const created = [];
  list.forEach((branch, index) => {
    if (ctx.exists(`refs/heads/${branch}`)) return;
    if (index !== list.length - 1 || index === 0) throw failed(`${branch} does not exist: only the top branch is created.`);
    ctx.git('branch', '--no-track', branch, list[index - 1]);
    created.push(branch);
  });
  for (let index = 1; index < list.length; index++)
    if (!ctx.isAncestor(`refs/heads/${list[index - 1]}`, `refs/heads/${list[index]}`)) throw escalate(`${list[index]} does not hold ${list[index - 1]}, so it is not stacked on it. Restack it first.`, { branches: list, created });
  const outputs = { branches: list, created, local: null, localError: null };
  const local = (args) => {
    const result = ctx.exec('gh', args);
    if (result.code !== 0) outputs.localError = ctx.ghReason(result);
    return result.code === 0;
  };
  if (ctx.exec('gh', ['stack', '--version']).code !== 0) outputs.local = 'unavailable';
  else {
    const below = list[list.length - 2];
    const top = list[list.length - 1];
    const switched = below === start || ctx.exec('git', ['switch', '--quiet', below]).code === 0;
    const view = switched ? ctx.stackView() : null;
    if (!switched) outputs.local = 'failed';
    else if (!view) outputs.local = local(['stack', 'init', ...list]) ? 'init' : 'failed';
    else if (view.branches.some((entry) => entry.name === top)) outputs.local = 'already';
    else if (view.branches.at(-1)?.name !== below) outputs.local = 'not-at-top';
    else outputs.local = local(['stack', 'add', top]) ? 'add' : 'failed';
    if (ctx.current() !== start) ctx.exec('git', ['switch', '--quiet', start]);
  }
  if (andLink) outputs.link = link(ctx, {}).outputs;
  return { verdict: 'CREATED', summary: `stack of ${list.length} branches; local gh stack: ${outputs.local}${outputs.link ? `; linked: ${outputs.link.linked}` : ''}`, outputs };
};

const COMMANDS = { status: (ctx, options) => (options.part ? partStatus(ctx, options) : status(ctx, options)), restack, owner, create, link };

// The result of a command, DONE or not.
export const runCommand = (cwd, command, options) => {
  const ctx = context(cwd);
  let result;
  try {
    if (!COMMANDS[command]) throw failed(`unknown command ${command}: give status, restack, owner, create or link.`);
    result = { status: 'DONE', questions: [], escalation: null, ...COMMANDS[command](ctx, options) };
  } catch (error) {
    const stop = error instanceof Stop ? error : failed(error.message);
    result = {
      status: stop.status,
      verdict: null,
      summary: stop.message.split('\n')[0],
      outputs: stop.outputs ?? {},
      questions: stop.questions,
      escalation: stop.status === 'ESCALATE' ? { kind: stop.kind, reason: stop.message } : null,
    };
  }
  return { ...result, evidence: ctx.evidence };
};

// The stacker's step: request.json in, result.json out.
export const runStep = (folder) => {
  const request = JSON.parse(readFileSync(join(folder, 'request.json'), 'utf8'));
  const params = request.params ?? {};
  const result = runCommand(request.repo, params.command, {
    base: params.base ?? request.base,
    part: params.part ?? null,
    merged: yesNo(params.merged),
    stash: params.stash === true,
    baseTip: params['base-tip'] ?? null,
    lines: params.lines,
    branches: params.branches,
    urls: params.urls,
    link: params.link === true,
    folder,
  });
  const out = { contract: 1, role: request.role, step: request.step, head: request.head, status: result.status, verdict: result.verdict, summary: result.summary, outputs: result.outputs, evidence: result.evidence, questions: result.questions, escalation: result.escalation };
  writeFileSync(join(folder, 'result.json'), `${JSON.stringify(out, null, 2)}\n`);
  return `${out.status} ${request.role} ${request.step}: ${out.summary} → ${join(folder, 'result.json')}`;
};

const parse = (argv) => {
  const options = { merged: null, stash: false, link: false, positional: [] };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const value = () => {
      const next = argv[++index];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === '--base') options.base = value();
    else if (arg === '--part') options.part = value();
    else if (arg === '--merged') {
      options.merged = yesNo(value());
      if (options.merged === null) throw new Error('--merged takes yes or no');
    } else if (arg === '--base-tip') options.baseTip = value();
    else if (arg === '--step') options.step = value();
    else if (arg === '--stash') options.stash = true;
    else if (arg === '--link') options.link = true;
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else options.positional.push(arg);
  }
  return options;
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let options;
  try {
    options = parse(process.argv.slice(2));
  } catch (error) {
    console.error(`pr-stack: ${error.message}`);
    process.exit(2);
  }
  if (options.step) {
    try {
      console.log(runStep(options.step));
    } catch (error) {
      console.error(`FAILED stacker: ${error.message}`);
      process.exit(1);
    }
    process.exit(0);
  }
  const [command, ...rest] = options.positional;
  if (!command) {
    console.error('usage: node pr-stack.mjs status|restack|owner|create|link [options] | --step <folder>');
    process.exit(2);
  }
  const listKey = { owner: 'lines', create: 'branches', link: 'urls' }[command];
  if (listKey) options[listKey] = rest;
  const { evidence, ...result } = runCommand(process.cwd(), command, options);
  console.log(JSON.stringify(result, null, 2));
  process.exit({ DONE: 0, FAILED: 1 }[result.status] ?? 3);
}

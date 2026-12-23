// Owns the findings file of a review, and the audit file of a refactor. The
// JSON is the source of truth, and the Markdown that a person reads is
// rendered from it, so no model keeps the IDs, the counts or the skip
// matching by hand.
//
//   .mochi/reviews/REV-<YYYYMMDD>-<id>.json   written only by this script
//   .mochi/reviews/REV-<YYYYMMDD>-<id>.md     rendered by `render`
//   .mochi/reviews/REF-<YYYYMMDD>-<id>.json   the same, for --kind audit
//
//   node findings-file.mjs <command> --id <pr or slug> [--kind review|audit] [--repo <path>] ...
//
// --kind audit (every command of the audit gives it) is refactor's audit of
// an area as it stands: <id> is the area's slug. It has no diff, so a
// finding is never pre-existing: its tag is important or nit. Its file has
// candidates (`candidate`, `mark`) and renders as Bugs, Candidates and
// Later. since, comments and posted are for a review only.
//
//   init --kind audit --title <area> [--goal <text>]
//        an audit of the area at HEAD. An old Markdown-only REF file of
//        the area is named in "old" and kept: the new audit starts next to it.
//   init --base <ref> [--head <sha>] [--depth quick|standard|deep] [--models cheap|balanced|thorough] [--title <text>] [--from <old id>]
//        finds the file by its ID at any date (a resumed review), or creates
//        it with today's date. --head, as given to select-reviewers, when the
//        change is not the working tree. --from renames the file of an earlier ID (the
//        branch slug, before the pull request existed), keeping its date.
//        --models is the user's review_models (cheap by default, also for
//        a file that has none); a resume saves this session's tier, and
//        candidates gives the voters' models through it.
//   area <name> --state pending|current|done|out
//   merge --round <n> <step folder>...
//        merges the findings of finder and security-reviewer results
//        (result.json, with the area and the diff from request.json). A
//        finder with params.mode "spec" also gives the requirements that are
//        met, kept in the file. now-met names each open spec finding whose
//        requirement is one of them, and not-mentioned each open or skipped
//        one whose requirement the result does not have at all. A
//        convention.* finding needs its proof in "cites": see
//        checkConvention. new-places names each open rule finding that got
//        the places where the change breaks its rule again. A result that
//        fails role-result-check.mjs refuses the whole merge, and the error
//        names each such folder
//   tool --round <n> --area <name> --path <p> [--line <n>] --claim <text>
//        --evidence <command and exit code> [--class <c>]
//        a lint or typecheck failure on a line the change adds: one
//        Important finding from the tool, decided without a vote
//   candidates --round <n> [--agents <n>]
//        the findings that need a vote, each with the voters of its first
//        stage (2 of a vote of 3 with a threshold of 2: the third runs only
//        when they leave the result open), and agents { voters, most,
//        budget, over }: the verifiers that start now, the most that the
//        vote can start over all its stages, and review_agents (--agents).
//        over compares only the ones that start now. For a one-voter
//        pre-existing proposal, voters has 1 and most has the preset's full
//        voters, to which it can widen.
//   vote --round <n> <step folder>...
//        records verifier results (params.finding names the finding):
//        confirmed, refuted, pending, widened (IDs: a one-voter
//        pre-existing proposal that its voter tagged important, which now
//        needs the preset's full vote), and next { id, voters, models }:
//        the verifiers to launch for each finding still open, the fewest
//        that could decide it, on the next models of the preset. A staged
//        vote gives the verdict and the tag of the full vote. A result
//        that is missing or fails role-result-check.mjs is no vote: rejected
//        { step, id, problems } names it, and its finding still gets its
//        next voters. The other folders of the call count
//   reviewed --round <n> [--head <sha>]
//        records what round n reviews: the commit --head names, else the
//        working tree as a tree ID (uncommitted and untracked files in it).
//        Run it when the round starts.
//   since --round <n> [--head <sha>] [--whole]
//        { from, to, files, whole }: two tree IDs for
//        `git diff <from> <to> -- <files>`. Round 1, --whole, or a round
//        after one that recorded nothing: the whole change, from the merge
//        base. Otherwise what changed since round n-1 reviewed. Staged,
//        uncommitted and untracked files all count. After a spec check, also
//        requirements: the text of each one so far, with no state
//   candidate --title <text> --findings <id,id> --cost <text> --files <p,p>
//        --pinning covered|partly|none --size S|M|L --grade high|medium
//        (audit) groups open findings that are no bug into one refactor
//        candidate, R-<n>
//   mark <R-n> --state open|planned|done|skipped [--reason <text>]
//        (audit) a candidate's state: [ ], [p], [x] or [~]
//   answer <finding id> --verdict fixed|wrong|intentional|not-worth-it
//        --reason <text> [--evidence <text>] [--by builder|user]
//   picked --ids <id,id>
//        (review) the picked findings for the builder's fix-mode request:
//        each one's text, path:line, evidence and its votes' reasons
//   judged <builder step folder>
//        (review) records the builder's verdicts as its answers. The result
//        must pass role-result-check.mjs. A fixed verdict needs a changed
//        path, and every changed path committed
//   open [--tag important|pre-existing|nit] [--area <name>]
//   render
//   comments --pr <n> [--ids <id,id>] [--head <sha>]
//        one comment per finding, as JSON; the coordinator posts them after
//        approval. comments can go inline: their line is in the diff of the
//        pull request, whose last pushed commit is --head (HEAD without it).
//        body has the others (no file, no line, or a line outside the diff):
//        GitHub refuses a whole review for one such inline comment. A line is
//        the one in the tree that the finding's round reviewed, so it is
//        moved to where --head has it; not-in-head names each finding whose
//        line --head lacks, for example code of a local commit. With --ids, a
//        fixed finding that is not posted counts too: its fix may never be
//        pushed
//   posted <finding id>... --comment <url>
//
// Each command prints JSON (render prints the Markdown path). A command that
// breaks a rule exits 1 with the reason and changes nothing; wrong arguments
// exit 2. The rules:
// - IDs are the area's initial plus a number, and never change.
// - A spec finding (class spec.*) may have no path. It is the same finding as
//   another only by its requirement, never pre-existing, and outside the nit
//   cap.
// - A convention.rule finding is the same as another by the rule it cites. A
//   convention nit has a cap of its own ("convention-nit-cap").
// - A finding is never deleted: a refuted one becomes "dropped".
// - A finding awaiting its vote counts as open, and blocks.
// - A .mochi/ or .mochi/reviews/ that git tracks anything in (in any
//   spelling the disk folds to it), or that links elsewhere, is refused
//   before any read (state-dirs.mjs): merge and vote also read step folders
//   under .mochi/runs/.
// - A tree or a ref read from the file goes to git only as an object ID.
// - Nits are capped per round (review-presets.json "nit-cap").
// - The builder cannot close a security finding with "intentional" or
//   "not-worth-it": that answer needs the user.
// - A builder's "wrong" on a finding the vote confirmed is a disagreement.
import { execFileSync } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addedLines, movedLine, newLineAt, shownLines } from './diff-lines.mjs';
import { agentsSince, byRole } from '../../../scripts/cost-line.mjs';
import { checkStep } from '../../../scripts/role-result-check.mjs';
import { ensureState, hostileState } from '../../../scripts/state-dirs.mjs';
import { mapSpec, readSetting } from './review-settings.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PRESETS = JSON.parse(readFileSync(join(HERE, 'review-presets.json'), 'utf8'));
const TAGS = ['important', 'pre-existing', 'nit'];
const RANK = { important: 3, 'pre-existing': 2, nit: 1 };
const VERDICTS = ['fixed', 'wrong', 'intentional', 'not-worth-it'];
const DEPTH_ORDER = ['quick', 'standard', 'deep'];
const AREA_STATES = { pending: '', current: ' ▶', done: ' ✅', out: ' ⏸ (out of scope)' };
const NEAR = 3;
const KINDS = { review: 'REV-', audit: 'REF-' };
const CANDIDATE_STATES = { open: '[ ]', planned: '[p]', done: '[x]', skipped: '[~]' };
const GRADES = { critical: '🔴 Critical', high: '🟠 High', medium: '🟡 Medium', minor: '🔵 Minor' };
// In an audit, a finding of these classes is a bug, for /mochi:fix-bug, and
// never a refactor candidate: wrong behaviour, not structure.
const isBug = (finding) =>
  finding.security ||
  (finding.tag !== 'nit' && (/^(bug|security|data|perf|a11y)\./.test(finding.class) || /^tests\.unprotected-/.test(finding.class) || finding.class === 'code.looks-wired-but-dead'));

class RuleError extends Error {}
class UsageError extends Error {}

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
};

const parse = (argv) => {
  const [command, ...rest] = argv;
  const flags = {};
  const positional = [];
  for (let at = 0; at < rest.length; at++) {
    if (rest[at] === '--whole') {
      flags.whole = true;
      continue;
    }
    if (rest[at].startsWith('--')) {
      const value = rest[at + 1];
      if (value === undefined || value.startsWith('--')) throw new UsageError(`${rest[at]} needs a value`);
      flags[rest[at].slice(2)] = value;
      at++;
    } else positional.push(rest[at]);
  }
  if (!command) throw new UsageError('give a command');
  const safe = (value) => /^[A-Za-z0-9._-]+$/.test(value);
  if (!flags.id || !safe(flags.id)) throw new UsageError('--id <pr number or slug> is required (letters, digits, . _ -)');
  if (flags.from !== undefined && !safe(flags.from)) throw new UsageError('--from takes an ID: letters, digits, . _ -');
  flags.kind ??= 'review';
  if (!(flags.kind in KINDS)) throw new UsageError('--kind must be review or audit');
  return { command, flags, positional };
};

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const save = (path, data) => {
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(temporary, path);
};

// The tree that `git add -A` would write, without the review's own working
// state, through a temporary index file: the real index is never touched,
// and git writes only objects. Only untracked state is left out: a plan or
// a .mochi file that the project tracks stays as it is.
const workingTree = (root) => {
  const dir = mkdtempSync(join(tmpdir(), 'findings-index-'));
  const index = join(dir, 'index');
  try {
    const real = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-path', 'index'], { cwd: root, encoding: 'utf8' }).trim();
    if (existsSync(real)) copyFileSync(real, index);
    const untracked = execFileSync('git', ['ls-files', '-z', '--others', '--exclude-standard', '--', '.reviews', '.plans', '.mochi'], {
      cwd: root,
      encoding: 'utf8',
    });
    const env = { ...process.env, GIT_INDEX_FILE: index };
    const git = (argv, input) =>
      execFileSync('git', ['--literal-pathspecs', ...argv], { cwd: root, encoding: 'utf8', env, input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] }).trim();
    git(['add', '-A']);
    if (untracked) git(['rm', '-q', '--cached', '--ignore-unmatch', '--pathspec-from-file=-', '--pathspec-file-nul'], untracked);
    return git(['write-tree']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
// An object ID, as git prints it: a value read back from the findings file
// goes to git only when it is one, never as an option or a ref expression.
const OBJECT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const objectId = (value, what) => {
  if (typeof value !== 'string' || !OBJECT_ID.test(value)) throw new RuleError(`${what} is not an object ID: ${JSON.stringify(value)}`);
  return value;
};
const gitRaw = (root, ...argv) => execFileSync('git', ['-c', 'core.quotePath=false', ...argv], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
const gitIn = (root, ...argv) => gitRaw(root, ...argv).trim();
// A ref given on the command line or kept in the file (the base): a commit,
// or exit 1. Never read as an option.
const commitOf = (root, ref, what) => {
  if (typeof ref !== 'string' || !ref || ref.startsWith('-')) throw new RuleError(`${what} is not a ref: ${JSON.stringify(ref)}`);
  try {
    return gitIn(root, 'rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`);
  } catch {
    throw new RuleError(`${what} ${ref} is not a commit`);
  }
};
const treeOf = (root, head) => (head ? gitIn(root, 'rev-parse', '--verify', '--end-of-options', `${commitOf(root, head, '--head')}^{tree}`) : workingTree(root));
// The tree the change starts from: the merge base of the review's base and
// its head (or HEAD, for a working tree).
const startTree = (root, data, head) => {
  const base = commitOf(root, data.base, 'the base');
  const tip = head ? commitOf(root, head, '--head') : gitIn(root, 'rev-parse', '--verify', 'HEAD');
  return gitIn(root, 'rev-parse', '--verify', '--end-of-options', `${gitIn(root, 'merge-base', '--end-of-options', base, tip)}^{tree}`);
};

const repoRoot = (repo) => execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
// REV-<YYYYMMDD>-<id>.json (REF- for an audit), compared as a string: the
// ID is never part of a regular expression.
const PREFIX = 'REV-YYYYMMDD-'.length;
const isFileOf = (name, id, kind = 'review', extension = '.json') =>
  name.length === PREFIX + id.length + extension.length && name.startsWith(KINDS[kind]) && /^\d{8}-$/.test(name.slice(4, PREFIX)) && name.endsWith(`-${id}${extension}`);
const findFile = (dir, id, kind = 'review', extension = '.json') => {
  if (!existsSync(dir)) return null;
  const found = readdirSync(dir).filter((name) => isFileOf(name, id, kind, extension)).sort();
  return found.length ? join(dir, found[found.length - 1]) : null;
};

// The lines a finding cites on its own path: its line and its instances.
const citedLines = (finding) => {
  const lines = new Set(finding.line ? [finding.line] : []);
  for (const instance of finding.instances ?? []) {
    const match = String(instance).match(/^(.*):(\d+)$/);
    if (match && match[1] === finding.path) lines.add(Number(match[2]));
  }
  return [...lines];
};
const near = (a, b) => citedLines(a).some((line) => citedLines(b).some((other) => Math.abs(line - other) <= NEAR));
const plainText = (value) => {
  let text = String(value ?? '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
  while (text.endsWith('.') || text.endsWith('!')) text = text.slice(0, -1).trimEnd();
  return text;
};
const isSpec = (finding) => String(finding.class).startsWith('spec.');
// A requirement as two quotes of it compare: without its list mark, checkbox
// or number, the other Markdown marks and the final punctuation.
const requirementText = (requirement) =>
  plainText(requirement)
    .replace(/^(?:[-*+]|\d+[.)]) /, '')
    .replace(/^\[[ x]\] /, '')
    .replace(/[*_`]/g, '')
    .replace(/[\s.!;:,]+$/, '');
// What a finding is about, for a class where the path and the line do not
// say it: a requirement, or the rule that it breaks. Null for every other
// class.
const identityOf = (finding) => {
  if (isSpec(finding)) return requirementText(finding.requirement ?? finding.claim);
  return finding.class === 'convention.rule' ? `rule ${finding.cites?.[0]}` : null;
};
const same = (a, b) => {
  const [one, two] = [identityOf(a), identityOf(b)];
  if (one !== null || two !== null) return one === two;
  return a.path === b.path && a.class === b.class;
};
// Whether two findings that are the same also point at the same place: an
// identity stands for the place.
const samePlace = (a, b) => identityOf(a) !== null || near(a, b);
// Two finders give different examples of one pattern, in different words: it
// is the same one at a near line when both say what it is about ("of": names,
// errors, exports or tests), else only with the same claim.
const PATTERN = 'convention.pattern';
const samePattern = (a, b) => near(a, b) && (a.of && b.of ? plainText(a.of) === plainText(b.of) : plainText(a.claim) === plainText(b.claim));
// Two reports in one merge become one finding only when the class says what
// the bug is: two `other` findings are two. Across rounds, `same` still
// matches an `other` finding with its earlier self (a repeat, a skip).
const mergeable = (a, b) => same(a, b) && a.class !== 'other' && (a.class !== PATTERN || samePattern(a, b));
// An earlier `other` finding is the same one only at a near line with the
// same claim: its class says nothing, so a skip of one never hides another.
// Two `other` findings that both cite no line are near each other.
const nearOrLineless = (a, b) => near(a, b) || (!citedLines(a).length && !citedLines(b).length);
const sameEarlier = (earlier, finding) => {
  if (!same(earlier, finding)) return false;
  if (finding.class === PATTERN) return samePattern(earlier, finding);
  return finding.class !== 'other' || (nearOrLineless(earlier, finding) && plainText(earlier.claim) === plainText(finding.claim));
};

// The initial of the area's folder ("TypeScript — server/" gives S), else of
// its name.
const initial = (area) => ((area.split(' — ')[1] ?? '').match(/[A-Za-z]/)?.[0] ?? area.match(/[A-Za-z]/)?.[0] ?? 'X').toUpperCase();
const nextId = (data, area) => {
  const letter = initial(area);
  const numbers = data.findings
    .filter((finding) => finding.id.startsWith(`${letter}-`) && /^\d+$/.test(finding.id.slice(letter.length + 1)))
    .map((finding) => Number(finding.id.slice(letter.length + 1)));
  return `${letter}-${Math.max(0, ...numbers) + 1}`;
};
const roundOf = (data, n) => {
  let round = data.rounds.find((entry) => entry.n === n);
  if (!round) {
    round = { n, dropped: [] };
    data.rounds.push(round);
    data.rounds.sort((a, b) => a.n - b.n);
  }
  return round;
};
const needsVote = (finding) => finding.tag !== 'nit';
// How many voters a finding needs, and how many must confirm it, by the
// depth's preset. Found by two finders on their own, or proposed
// pre-existing: one voter.
const voteSize = (finding, preset) => {
  const shortcut = (finding['found-by'] >= 2 || finding.tag === 'pre-existing') && preset.voters.length > 1;
  return { needed: shortcut ? 1 : preset.voters.length, threshold: shortcut ? 1 : preset.threshold };
};
// A finding that one finder saw and the merge proposed pre-existing gets one
// voter. When that voter tags it important, one vote would make it
// Important: it widens to the preset's full vote instead.
const canWiden = (data, finding, preset) =>
  data.kind !== 'audit' && finding.tag === 'pre-existing' && finding['found-by'] < 2 && finding.votes?.needed === 1 && !finding.votes.widened && preset.voters.length > 1;
const verifierModels = (data, specs) => specs.map((spec) => mapSpec(spec, 'verifier', readSetting('models', data.models).value));
// Whether a vote that reached its threshold could still change its tag: the
// stage stops only where the full vote would give the same tag.
const tagOpen = (votes) => {
  const left = votes.needed - votes.list.length;
  if (left <= 0) return false;
  const tags = votes.list.filter((vote) => vote.verdict === 'CONFIRMED').map((vote) => vote.tag);
  if (!votes.widened) return new Set(tags).size > 1;
  const important = tags.filter((tag) => tag === 'important').length;
  return important < votes.threshold && important + left >= votes.threshold;
};
// The next stage of a finding's vote: the fewest voters that could decide
// it, on the preset's next models. A vote at its threshold whose tag is
// still open gets every vote left.
const nextOf = (data, finding, preset) => {
  const { votes } = finding;
  const cast = votes.list.length;
  const voters =
    votes.confirmed >= votes.threshold
      ? votes.needed - cast
      : Math.min(votes.needed - cast, votes.threshold - votes.confirmed, votes.needed - votes.threshold + 1 - votes.refuted);
  return { voters, models: verifierModels(data, preset.voters.slice(cast, cast + voters)) };
};
const awaitingVote = (finding) => finding.state === 'open' && needsVote(finding) && finding.votes?.decided !== 'confirmed';
const summary = (finding) => `${finding.path ?? 'no file'}:${finding.line ?? '?'} ${finding.class}: ${finding.claim}`;
// The other places of a convention finding, as one finding has them all.
const alsoAt = (finding) => (finding.cites ? placesOf(finding).slice(1).join(', ') : '');
const whereOf = (finding) => (finding.path ? `${finding.path}${finding.line ? `:${finding.line}` : ''}` : 'no file');

// The lines of a file in the reviewed tree: the head's copy when the
// review has one, else the working tree. Null for a path that is not there,
// a binary file, or anything git or the disk cannot give.
const linesIn = (root, head) => (path) => {
  try {
    if (typeof path !== 'string' || !path || path.startsWith('-') || isAbsolute(path) || path.split('/').includes('..')) return null;
    const text = head ? gitRaw(root, 'show', '--end-of-options', `${head}:${path}`) : readFileSync(join(root, path), 'utf8');
    if (text.includes('\0')) return null;
    return text.replace(/\n$/, '').split('\n');
  } catch {
    return null;
  }
};

// A cited line that the file cannot have (0, or past its end) is most often
// the line's position in the diff file that the role read. When that
// position in the step's diff is an added or context line of the same path,
// it becomes that line's number in the file; else the line is left out and
// a note says what was cited. A line inside the file, or a path that is not
// in the tree, stays as it is. Instances get the same, so the grouping and
// the tag see the real lines.
const guardLine = (finding, diffText, countOf) => {
  const count = countOf(finding.path);
  if (count === null) return { finding, change: null };
  const fix = (line) => {
    if (!Number.isInteger(line) || (line >= 1 && line <= count)) return { line };
    const mapped = diffText ? newLineAt(diffText, line, finding.path) : null;
    return { line: mapped, from: line };
  };
  const next = { ...finding };
  let change = null;
  const own = fix(finding.line);
  if (own.from !== undefined) {
    next.line = own.line;
    if (own.line === null) next['line-note'] = `cited :${own.from}, past the end of ${finding.path} (${count} lines)`;
    else next['line-from'] = own.from;
    change = { from: own.from, to: own.line };
  }
  if (Array.isArray(finding.instances))
    next.instances = finding.instances.map((instance) => {
      const match = String(instance).match(/^(.*):(\d+)$/);
      if (!match || match[1] !== finding.path) return instance;
      const fixed = fix(Number(match[2]));
      return fixed.line === null ? match[1] : `${match[1]}:${fixed.line}`;
    });
  return { finding: next, change };
};

const isConvention = (finding) => String(finding.class).startsWith('convention.');
// The files that a citation can name: the reviewed tree's, but the base's
// REVIEW.md, which is the copy that the finders get.
const citedIn = (root, base, head) => {
  const [atBase, atHead] = [linesIn(root, base), linesIn(root, head)];
  return (path) => (path === 'REVIEW.md' ? atBase(path) : null) ?? atHead(path);
};
// The line where the rule at a line starts: its list item, table row or
// paragraph, or the first one below a heading, so that two finders that cite
// two lines of one rule agree.
const ruleStart = (lines, line) => {
  const starts = (text) => /^\s*(?:[-*+]|\d+[.)]) |^#|^\s*\|/.test(text);
  let at = line;
  while (at > 1 && !starts(lines[at - 1]) && lines[at - 2].trim() && !lines[at - 2].startsWith('#')) at--;
  if (!lines[at - 1].startsWith('#')) return at;
  const below = lines.findIndex((text, index) => index >= at && text.trim());
  return below === -1 || lines[below].startsWith('#') ? at : below + 1;
};
// The cited lines that exist in the repository, each one once, as path:line
// from its root.
const realCites = (finding, root, linesOf) => {
  const cites = new Set();
  for (const cite of Array.isArray(finding.cites) ? finding.cites : []) {
    const [, given, number] = String(cite).match(/^(.+?):(\d+)(?:-\d+)?$/) ?? [];
    const path = given?.startsWith(`${root}/`) ? given.slice(root.length + 1) : given;
    const lines = path ? linesOf(path) : null;
    const line = Number(number);
    if (!lines || line < 1 || line > lines.length) continue;
    cites.add(`${path}:${finding.class === PATTERN ? line : ruleStart(lines, line)}`);
  }
  return [...cites];
};
// The places of a finding, and those of them that the open findings of the
// same rule do not have yet: another file, or a line that is not near.
const placesOf = (finding) => [...new Set([`${finding.path}:${finding.line}`, ...(finding.instances ?? [])])].filter((place) => /:\d+$/.test(place));
const newPlaces = (finding, open) => {
  const known = open.flatMap(placesOf).map(splitPlace);
  return placesOf(finding).filter((place) => {
    const { path, line } = splitPlace(place);
    return !known.some((other) => other.path === path && Math.abs(other.line - line) <= NEAR);
  });
};
const splitPlace = (place) => {
  const at = place.lastIndexOf(':');
  return { path: place.slice(0, at), line: Number(place.slice(at + 1)) };
};
// A convention finding with its proof checked, as a nit gets no vote: on a
// line that the change adds, with the rule that it breaks, or with two
// examples of the pattern that the change did not write itself. A rule keeps
// its hint; a pattern is always a nit.
const checkConvention = (finding, added, root, linesOf) => {
  const isAdded = (path, line) => Boolean(added?.get(path)?.has(line));
  const cites = realCites(finding, root, linesOf);
  if (!isAdded(finding.path, finding.line)) return { problem: 'a convention finding on a line that the change does not add' };
  if (finding.class === 'convention.rule') return cites.length ? { finding: { ...finding, cites } } : { problem: 'it cites no rule that exists in the repository' };
  if (finding.class !== PATTERN) return { problem: `${finding.class} is not a convention class` };
  const examples = cites.filter((cite) => {
    const { path, line } = splitPlace(cite);
    return !isAdded(path, line);
  });
  return examples.length >= 2 ? { finding: { ...finding, cites: examples, hint: 'nit' } } : { problem: `it cites ${examples.length} of the 2 examples that a pattern needs from before the change` };
};

// A step folder, or the result.json in it: the request is its sibling.
// `problems` is what role-result-check finds, a missing result too: with any,
// nothing of the result may be used.
const stepFiles = (given) => {
  const folder = resolve(given.endsWith('.json') ? dirname(given) : given);
  const request = join(folder, 'request.json');
  if (!existsSync(request)) throw new RuleError(`${folder}: no request.json`);
  const { problems, result } = checkStep(folder);
  return { folder, request: readJson(request), result, problems };
};
const refuseFailed = (steps) => {
  const failed = steps.filter(({ problems }) => problems.length);
  if (failed.length) throw new RuleError(`nothing is recorded, as these results fail role-result-check:\n${failed.map(({ folder, problems }) => `${folder}: ${problems.join(' ')}`).join('\n')}`);
};

// Keeps at most the cap of open nits in the round, for the convention nits
// apart from the others, so that neither pushes out the other. Only the new
// ones (`fresh`) can be dropped, by found-by then order: a nit already handed
// out stays.
const capNits = (data, n, fresh) => [
  ...capKind(data, n, fresh, 'nit cap', PRESETS['nit-cap'], (finding) => !isSpec(finding) && !isConvention(finding)),
  ...capKind(data, n, fresh, 'convention nit cap', PRESETS['convention-nit-cap'], isConvention),
];
const capKind = (data, n, fresh, name, cap, ofKind) => {
  const nits = data.findings.filter((finding) => finding.round === n && finding.tag === 'nit' && finding.state === 'open' && ofKind(finding));
  const kept = nits.filter((finding) => !fresh.includes(finding.id));
  const ordered = nits.filter((finding) => fresh.includes(finding.id)).sort((a, b) => b['found-by'] - a['found-by'] || data.findings.indexOf(a) - data.findings.indexOf(b));
  const over = ordered.slice(Math.max(0, cap - kept.length));
  for (const finding of over) {
    finding.state = 'dropped';
    finding.dropped = `over the ${name} of ${cap} for round ${n}`;
  }
  return over.map((finding) => finding.id);
};

// The result of a round's spec check: the requirements that are met, each
// with its evidence, and the sources that they come from.
const specOf = (n, request, result) => ({
  round: n,
  sources: request.params.sources ?? [],
  met: (result.outputs?.met ?? []).map((entry) => (typeof entry === 'string' ? { requirement: entry, evidence: null } : { requirement: entry.requirement, evidence: entry.evidence ?? null })),
});
const metIn = (spec) => new Set(spec.met.map((entry) => requirementText(entry.requirement)));

// What a spec check says about the spec findings from before it: now-met,
// and not-mentioned (its spec changed, or its quote). One requirement can be
// met in one place and reported in another with the same words: a finding
// that this result reports again is never now-met.
const specChanges = (data, spec, incoming) => {
  const met = metIn(spec);
  const reported = new Set(incoming.filter(isSpec).map(identityOf));
  const unreported = data.findings.filter((finding) => isSpec(finding) && !reported.has(identityOf(finding)));
  const isMet = (finding) => met.has(identityOf(finding));
  return {
    'now-met': unreported.filter((finding) => finding.state === 'open' && isMet(finding)).map(({ id }) => id),
    'not-mentioned': unreported.filter((finding) => ['open', 'skipped'].includes(finding.state) && !isMet(finding)).map(({ id }) => id),
  };
};

// The text of each requirement so far, for a later spec check to quote in
// the same words.
const requirementsOf = (data) => {
  const texts = [...data.spec.met.map((entry) => entry.requirement), ...data.findings.filter(isSpec).map((finding) => finding.requirement)];
  return [...new Map(texts.map((text) => [requirementText(text), text])).values()];
};

// The "Spec:" line: how many requirements are met, and the findings of the
// others. Every open finding counts, also when the same words are met
// elsewhere; a closed one only when it is the last of its requirement and
// that is not met. One that the vote refuted is "not confirmed": the vote did
// not say that it is met.
const specLine = (data) => {
  const met = metIn(data.spec);
  const findings = data.findings.filter(isSpec);
  const last = new Map(findings.map((finding) => [identityOf(finding), finding]));
  const counted = findings.filter((finding) => finding.state === 'open' || (last.get(identityOf(finding)) === finding && !met.has(identityOf(finding))));
  const stateOf = (finding) => {
    if (finding.state === 'open') return finding.class.slice('spec.'.length);
    return finding.state === 'dropped' ? 'not confirmed' : finding.state;
  };
  const groups = new Map();
  for (const finding of counted) groups.set(stateOf(finding), [...(groups.get(stateOf(finding)) ?? []), finding.id]);
  const counts = [`${data.spec.met.length} met`, ...[...groups].map(([state, ids]) => `${ids.length} ${state} (${ids.join(', ')})`)];
  return `Spec: ${data.spec.sources.join(', ') || 'given'} — ${counts.join(', ')}`;
};

// Persona names are for display only: a persona.mjs that fails to load
// must not stop a review command, so it loads here, guarded.
let personas = null;
try {
  ({ personas } = await import('../../../scripts/persona.mjs'));
} catch {
  // No names: the render leaves out the Reviewed by line.
}

// The "Reviewed by" line of a review's Markdown: the roles of its rounds'
// step folders (.mochi/runs/<id>-r<n>/), with their persona names. Only the
// Markdown, which a person reads, gets the names: the JSON, which the roles
// get as `prior`, keeps role IDs. An audit gets none, as a refactor plan
// names its Markdown. Nothing here fails a render.
const reviewedBy = (data, context) => {
  if (!personas) return [];
  try {
    const dir = join(context.root, '.mochi/runs');
    const ofRound = new RegExp(`^${data.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-r\\d+$`);
    const runs = existsSync(dir) ? readdirSync(dir).filter((name) => ofRound.test(name)).sort().map((name) => join(dir, name)) : [];
    const agents = agentsSince({ since: '1970-01-01T00:00:00Z', runs });
    return agents.length ? [`Reviewed by: ${byRole(agents, personas().label)}`] : [];
  } catch {
    return [];
  }
};

const commands = {
  init(data, { flags }, context) {
    if (flags.depth && !['quick', 'standard', 'deep'].includes(flags.depth)) throw new UsageError('--depth must be quick, standard or deep');
    if (flags.kind === 'audit') {
      if (data) {
        const open = (data.candidates ?? []).filter((candidate) => ['open', 'planned'].includes(candidate.state)).map(({ id, state }) => ({ id, state }));
        // Where an interrupted audit goes on: findings that still need their
        // vote, and findings that no candidate groups yet.
        const grouped = new Set((data.candidates ?? []).flatMap((candidate) => candidate.findings));
        const live = data.findings.filter((finding) => finding.state === 'open');
        const awaiting = live.filter(awaitingVote).length;
        const ungrouped = live.filter((finding) => !awaitingVote(finding) && !isBug(finding) && !grouped.has(finding.id)).length;
        const bugs = live.filter((finding) => !awaitingVote(finding) && isBug(finding)).length;
        return { output: { file: context.file, created: false, old: null, ignored: context.ignored, candidates: open, awaiting, ungrouped, bugs, 'next-round': Math.max(0, ...data.rounds.map((round) => round.n)) + 1 } };
      }
      if (!flags.title) throw new UsageError('init --kind audit needs --title <area>');
      const base = gitIn(context.root, 'rev-parse', '--verify', 'HEAD');
      const fresh = { format: 1, kind: 'audit', id: flags.id, title: flags.title, goal: flags.goal ?? null, base, head: null, depth: 'standard', models: readSetting('models', flags.models).value, date: today(), areas: [], rounds: [], findings: [], candidates: [] };
      return { data: fresh, output: { file: context.file, created: true, old: context.old, ignored: context.ignored } };
    }
    if (data) {
      // A resumed review: the depth only goes up (a quick review resumed as
      // deep votes as deep), and the rounds say where it stopped.
      const raised = flags.depth && DEPTH_ORDER.indexOf(flags.depth) > DEPTH_ORDER.indexOf(data.depth) ? flags.depth : null;
      if (raised) {
        data.depth = raised;
        // An undecided vote counts by the new depth's preset; it only ever
        // asks for more votes, as the depth only goes up.
        for (const finding of data.findings) {
          if (!finding.votes || finding.votes.decided) continue;
          const size = voteSize(finding, PRESETS[raised]);
          finding.votes.needed = Math.max(finding.votes.needed, size.needed);
          finding.votes.threshold = Math.max(finding.votes.threshold, size.threshold);
        }
      }
      // The models follow this session's setting (review_models), so that
      // its votes run on the tier that the user has set now.
      const models = flags.models === undefined ? null : readSetting('models', flags.models).value;
      const retiered = models !== null && models !== (data.models ?? 'cheap');
      if (retiered) data.models = models;
      const last = Math.max(0, ...data.rounds.map((round) => round.n), ...data.findings.map((finding) => finding.round));
      const rounds = data.rounds.map((round) => ({ n: round.n, reviewed: round.reviewed ?? null }));
      const output = { file: context.file, created: false, moved: null, ignored: context.ignored, depth: data.depth, models: data.models ?? 'cheap', raised: Boolean(raised), rounds, 'next-round': last + 1 };
      return { data: raised || retiered ? data : undefined, output };
    }
    if (!flags.base) throw new UsageError('init needs --base <ref>');
    const fresh = { format: 1, id: flags.id, title: flags.title ?? null, base: flags.base, head: flags.head ?? null, depth: flags.depth ?? 'standard', models: readSetting('models', flags.models).value, date: today(), areas: [], rounds: [], findings: [] };
    return { data: fresh, output: { file: context.file, created: true, moved: null, ignored: context.ignored } };
  },

  area(data, { flags, positional }) {
    const [name] = positional;
    if (!name || !(flags.state in AREA_STATES)) throw new UsageError('area <name> --state pending|current|done|out');
    const area = data.areas.find((entry) => entry.name === name);
    if (area) area.state = flags.state;
    else data.areas.push({ name, state: flags.state });
    return { data, output: { areas: data.areas } };
  },

  merge(data, { flags, positional }, context) {
    const n = Number(flags.round);
    if (!Number.isInteger(n) || n < 1 || !positional.length) throw new UsageError('merge --round <n> <step folder>...');
    if (n > PRESETS['round-cap']) throw new RuleError(`round ${n} is over the round cap of ${PRESETS['round-cap']}`);
    const round = roundOf(data, n);
    const incoming = [];
    const notDone = [];
    const audit = data.kind === 'audit';
    const change = audit ? null : context.changeLines(data.base, data.head ?? null);
    const diffs = new Map();
    const diffTexts = new Map();
    const linesOf = linesIn(context.root, data.head ?? null);
    const countOf = audit ? () => null : (path) => linesOf(path)?.length ?? null;
    const citedLinesOf = citedIn(context.root, data.base, data.head ?? null);
    const lines = [];
    const unproven = [];
    let spec = null;
    const steps = positional.map(stepFiles);
    for (const { folder, request } of steps)
      if (!['finder', 'security-reviewer'].includes(request.role)) throw new RuleError(`${folder}: role ${request.role} is not a finder or the security reviewer`);
    refuseFailed(steps);
    steps.forEach(({ folder, request, result }, source) => {
      if (result.status !== 'DONE') {
        notDone.push(`${folder}: ${result.status}`);
        return;
      }
      const area = typeof request.params?.area === 'string' ? request.params.area : request.params?.area?.name;
      if (!area) throw new RuleError(`${folder}: the request names no area`);
      if (request.params?.mode === 'spec') spec = specOf(n, request, result);
      const diffPath = request.params?.diff ? (isAbsolute(request.params.diff) ? request.params.diff : resolve(request.repo ?? '.', request.params.diff)) : null;
      if (!audit && diffPath && !diffs.has(diffPath)) {
        const text = existsSync(diffPath) ? readFileSync(diffPath, 'utf8') : null;
        diffTexts.set(diffPath, text);
        diffs.set(diffPath, text === null ? null : addedLines(text));
      }
      for (const given of result.outputs?.findings ?? []) {
        if ((!given.path && !isSpec(given)) || !given.class || !given.claim) throw new RuleError(`${folder}: a finding needs path, class and claim`);
        const { finding: guarded, change: moved } = audit ? { finding: given, change: null } : guardLine(given, diffPath ? diffTexts.get(diffPath) : null, countOf);
        if (moved) lines.push({ folder, finding: summary(guarded), cited: moved.from, line: moved.to });
        const added = audit ? null : (change ?? (diffPath ? diffs.get(diffPath) : null));
        const { finding, problem } = isConvention(guarded) ? checkConvention(guarded, added, context.root, citedLinesOf) : { finding: guarded };
        if (problem) {
          unproven.push({ finding: summary(guarded), reason: problem });
          continue;
        }
        incoming.push({ ...finding, area, source, security: request.role === 'security-reviewer', added });
      }
    });

    // Same path, same class, lines near each other: one finding.
    const groups = [];
    for (const finding of incoming) {
      // Two findings of one role are two findings: only another role's
      // report of the same bug merges into it. A broken rule is one finding,
      // whoever reports it and in how many files, but only two roles that
      // report one place found the same thing twice.
      const isRule = finding.class === 'convention.rule';
      const group = groups.find((entry) => mergeable(entry.first, finding) && samePlace(entry.first, finding) && (isRule || !entry.sources.has(finding.source)));
      if (group) {
        if (!isRule || (finding.path === group.first.path && near(finding, group.first))) group.sources.add(finding.source);
        if (isRule) group.first.instances = [...(group.first.instances ?? []), `${group.first.path}:${group.first.line}`, `${finding.path}:${finding.line}`];
        if (finding.claim !== group.first.claim) group.merged.push(finding);
        group.first.instances = [...new Set([...(group.first.instances ?? []), ...(finding.instances ?? [])])];
        if (finding.hint === 'important') group.first.hint = 'important';
        group.first.security ||= finding.security;
      } else groups.push({ first: { ...finding }, sources: new Set([finding.source]), merged: [] });
    }

    const changes = spec ? specChanges(data, spec, incoming) : {};
    if (spec) data.spec = spec;

    const added = [];
    const dropped = [...unproven];
    round.dropped.push(...unproven);
    const merged = [];
    const placed = [];
    for (const { first, sources, merged: others } of groups) {
      const cited = first.added?.get(first.path);
      const tag =
        first.hint === 'nit' ? 'nit' : !isSpec(first) && first.added && first.line && !(cited && cited.has(first.line)) ? 'pre-existing' : 'important';
      // Only findings that came before this merge: one finder's two findings
      // are not repeats of each other.
      const earlier = data.findings.filter((finding) => sameEarlier(finding, first) && !added.includes(finding.id));
      const skipped = earlier.find((finding) => finding.state === 'skipped' && RANK[tag] <= RANK[finding.tag]);
      let open = earlier.find((finding) => finding.state === 'open' && samePlace(finding, first));
      // A rule that is broken again at a new place: the open finding takes
      // the place. A posted one does not, as its comment names only the old
      // places, so the new ones are a finding of their own.
      if (open && !skipped && first.class === 'convention.rule') {
        const same = earlier.filter((finding) => finding.state === 'open');
        const places = newPlaces(first, same);
        const unposted = same.find((finding) => !finding.posted);
        if (places.length && unposted) {
          open = unposted;
          open.instances = [...new Set([...open.instances, ...places])];
          placed.push({ id: open.id, places });
        } else if (places.length) {
          open = undefined;
          Object.assign(first, splitPlace(places[0]), { instances: places });
        }
      }
      const reason = skipped
        ? `matches skipped ${skipped.id}`
        : open
          ? `repeat of ${open.posted ? 'posted' : 'open'} ${open.id}`
          : null;
      if (reason) {
        dropped.push({ finding: summary(first), reason });
        round.dropped.push({ finding: summary(first), reason });
        // The other reports merged into it go the same way, by name.
        for (const other of others) {
          const entry = { finding: summary(other), reason: `merged into a finding dropped as: ${reason}` };
          merged.push(entry);
          round.dropped.push(entry);
        }
        continue;
      }
      const skippedLower = earlier.find((finding) => finding.state === 'skipped');
      const fixed = earlier.find((finding) => finding.state === 'fixed');
      const record = {
        id: nextId(data, first.area),
        area: first.area,
        class: first.class,
        path: first.path ?? null,
        line: first.line ?? null,
        ...(isSpec(first) && { requirement: first.requirement ?? first.claim }),
        ...(isConvention(first) && { cites: first.cites, ...(first.of && { of: first.of }) }),
        ...(first['line-from'] !== undefined && { 'line-from': first['line-from'] }),
        ...(first['line-note'] !== undefined && { 'line-note': first['line-note'] }),
        instances: first.instances ?? [],
        claim: first.claim,
        consequence: first.consequence ?? null,
        evidence: first.evidence ?? null,
        fix: first.fix ?? null,
        tag,
        security: first.security,
        round: n,
        'found-by': sources.size,
        votes: null,
        state: 'open',
        answer: null,
        posted: null,
      };
      for (const other of others) {
        const entry = { finding: summary(other), reason: `merged into ${record.id}` };
        merged.push(entry);
        round.dropped.push(entry);
      }
      if (skippedLower) record.matches = `${skippedLower.id} (skipped at a lower tag)`;
      if (fixed) record['fixed-before'] = fixed.id;
      data.findings.push(record);
      added.push(record.id);
    }
    // An audit keeps every nit: its structural findings are nits, and a nit
    // gets no vote, so it costs no agent.
    for (const id of audit ? [] : capNits(data, n, added)) {
      added.splice(added.indexOf(id), 1);
      const finding = data.findings.find((entry) => entry.id === id);
      dropped.push({ finding: summary(finding), reason: finding.dropped });
    }
    return { data, output: { round: n, added, dropped, merged, lines, 'results-not-done': notDone, ...(placed.length && { 'new-places': placed }), ...changes } };
  },

  tool(data, { flags }) {
    const n = Number(flags.round);
    const line = flags.line === undefined ? null : Number(flags.line);
    if (!Number.isInteger(n) || n < 1 || !flags.area || !flags.path || !flags.claim || !flags.evidence || (line !== null && !(Number.isInteger(line) && line > 0)))
      throw new UsageError('tool --round <n> --area <name> --path <p> [--line <n>] --claim <text> --evidence <text> [--class <c>]');
    if (n > PRESETS['round-cap']) throw new RuleError(`round ${n} is over the round cap of ${PRESETS['round-cap']}`);
    roundOf(data, n);
    const finding = { path: flags.path, line, class: flags.class ?? 'tool.lint' };
    const open = data.findings.find((entry) => entry.state === 'open' && entry.source === 'tool' && same(entry, finding) && near(entry, finding));
    if (open) return { output: { round: n, added: [], repeat: open.id } };
    const record = {
      id: nextId(data, flags.area),
      area: flags.area,
      class: finding.class,
      path: flags.path,
      line,
      instances: [],
      claim: flags.claim,
      consequence: null,
      evidence: flags.evidence,
      fix: null,
      tag: 'important',
      security: false,
      source: 'tool',
      round: n,
      'found-by': 1,
      votes: { needed: 0, threshold: 0, confirmed: 0, refuted: 0, list: [], decided: 'confirmed' },
      state: 'open',
      answer: null,
      posted: null,
    };
    data.findings.push(record);
    return { data, output: { round: n, added: [record.id], repeat: null } };
  },

  candidates(data, { flags }) {
    const n = Number(flags.round);
    if (!Number.isInteger(n)) throw new UsageError('candidates --round <n>');
    const preset = PRESETS[data.depth];
    const pending = data.findings.filter((finding) => finding.round === n && awaitingVote(finding) && finding.votes?.decided !== 'refuted');
    const important = pending.filter((finding) => finding.tag === 'important').length;
    for (const finding of pending) {
      if (finding.votes) continue;
      finding.votes = { ...voteSize(finding, preset), confirmed: 0, refuted: 0, list: [], decided: null };
    }
    // The first stage, or what a part-voted finding still needs. A file from
    // before review_models has no tier: cheap.
    const stages = pending.map((finding) => nextOf(data, finding, preset));
    const voters = stages.reduce((sum, stage) => sum + stage.voters, 0);
    const most = pending.reduce((sum, finding) => sum + (canWiden(data, finding, preset) ? preset.voters.length : finding.votes.needed - finding.votes.list.length), 0);
    const budget = readSetting('agents', flags.agents).value;
    return {
      data,
      output: {
        round: n,
        important,
        agents: { voters, most, budget, over: voters > budget },
        candidates: pending.map((finding, index) => ({
          id: finding.id,
          ...stages[index],
          threshold: finding.votes.threshold,
          finding: { id: finding.id, path: finding.path, line: finding.line, ...(finding['line-note'] && { 'line-note': finding['line-note'] }), claim: finding.claim, evidence: finding.evidence, ...(identityOf(finding) !== null && { class: finding.class, requirement: finding.requirement, cites: finding.cites }) },
        })),
      },
    };
  },

  vote(data, { flags, positional }) {
    const n = Number(flags.round);
    if (!Number.isInteger(n) || !positional.length) throw new UsageError('vote --round <n> <step folder>...');
    const touched = new Set();
    const ignored = [];
    const rejected = [];
    for (const given of positional) {
      const { folder, request, result, problems } = stepFiles(given);
      if (request.role !== 'verifier') throw new RuleError(`${folder}: role ${request.role} is not the verifier`);
      const id = request.params?.finding;
      const finding = data.findings.find((entry) => entry.id === id);
      if (!finding) throw new RuleError(`${folder}: no finding ${id}`);
      if (!finding.votes) throw new RuleError(`${id} is not a candidate: run candidates --round ${n} first`);
      if (finding.votes.list.some((vote) => vote.step === folder)) continue;
      if (finding.votes.decided || finding.votes.list.length >= finding.votes.needed) {
        ignored.push(`${folder}: ${id} already has its ${finding.votes.decided ? 'decision' : 'votes'}`);
        continue;
      }
      touched.add(finding);
      if (problems.length) {
        rejected.push({ step: folder, id, problems });
        continue;
      }
      const clear = result.status === 'DONE' && ['CONFIRMED', 'REFUTED'].includes(result.verdict);
      const verdict = clear ? result.verdict : 'REFUTED';
      let tag = TAGS.includes(result.outputs?.tag) ? result.outputs.tag : finding.tag;
      // An audit reads the code as it stands: every finding was there before.
      // So was the code of an unmet requirement: the change should have met it.
      if ((data.kind === 'audit' || isSpec(finding)) && tag === 'pre-existing') tag = 'important';
      finding.votes.list.push({ step: folder, verdict, tag, reason: clear ? (result.outputs?.reason ?? result.summary ?? null) : `unclear (${result.status}), counted as refuted` });
      finding.votes[verdict === 'CONFIRMED' ? 'confirmed' : 'refuted']++;
    }
    const preset = PRESETS[data.depth];
    const confirmed = [];
    const refuted = [];
    const pending = [];
    const widened = [];
    for (const finding of touched) {
      const { votes } = finding;
      if (canWiden(data, finding, preset) && votes.confirmed >= votes.threshold && votes.list[0].tag === 'important') {
        Object.assign(votes, { needed: preset.voters.length, threshold: preset.threshold, widened: true });
        widened.push(finding.id);
        continue;
      }
      if (votes.confirmed >= votes.threshold && tagOpen(votes)) pending.push(finding.id);
      else if (votes.confirmed >= votes.threshold) {
        votes.decided = 'confirmed';
        const support = {};
        for (const vote of votes.list.filter((entry) => entry.verdict === 'CONFIRMED')) support[vote.tag] = (support[vote.tag] ?? 0) + 1;
        const ranked = Object.keys(support).sort((a, b) => support[b] - support[a] || RANK[b] - RANK[a]);
        // A widened finding is Important only on the threshold's votes for
        // it; otherwise its proposal stands, or the other votes' tag.
        const tag = votes.widened && (support.important ?? 0) < votes.threshold ? (ranked.find((entry) => entry !== 'important') ?? 'pre-existing') : ranked[0];
        finding.tag = tag;
        confirmed.push(finding.id);
      } else if (votes.refuted > votes.needed - votes.threshold) {
        votes.decided = 'refuted';
        finding.state = 'dropped';
        const why = votes.list.find((vote) => vote.verdict === 'REFUTED')?.reason;
        finding.dropped = `refuted by the vote, ${votes.confirmed}–${votes.refuted}${why ? `: ${why}` : ''}`;
        refuted.push(finding.id);
      } else pending.push(finding.id);
    }
    const capped = data.kind === 'audit' ? [] : capNits(data, n, confirmed.filter((id) => data.findings.find((finding) => finding.id === id).tag === 'nit'));
    const next = [...pending, ...widened].map((id) => ({ id, ...nextOf(data, data.findings.find((finding) => finding.id === id), preset) }));
    return { data, output: { round: n, confirmed: confirmed.filter((id) => !capped.includes(id)), refuted, pending, widened, next, 'over-nit-cap': capped, ignored, rejected } };
  },

  reviewed(data, { flags }, context) {
    const n = Number(flags.round);
    if (!Number.isInteger(n) || n < 1) throw new UsageError('reviewed --round <n> [--head <sha>]');
    if (n > PRESETS['round-cap']) throw new RuleError(`round ${n} is over the round cap of ${PRESETS['round-cap']}`);
    const round = roundOf(data, n);
    round.reviewed = { head: flags.head ? commitOf(context.root, flags.head, '--head') : null, tree: treeOf(context.root, flags.head) };
    return { data, output: { round: n, ...round.reviewed } };
  },

  since(data, { flags }, context) {
    if (data.kind === 'audit') throw new RuleError('since is for a review, not an audit');
    const n = Number(flags.round);
    if (!Number.isInteger(n) || n < 1) throw new UsageError('since --round <n> [--head <sha>] [--whole]');
    const to = treeOf(context.root, flags.head);
    // Round 1, --whole (what verifiers judge), or an earlier round that
    // recorded nothing (an interrupted one): the whole change. Otherwise
    // what changed since the tree the round before reviewed.
    const earlier = n > 1 && !flags.whole ? data.rounds.find((entry) => entry.n === n - 1)?.reviewed : null;
    const from = earlier ? objectId(earlier.tree, `round ${n - 1}'s reviewed tree`) : startTree(context.root, data, flags.head);
    // -z output is never trimmed: a path may start or end with a space.
    const files = gitRaw(context.root, 'diff', '--name-only', '-z', '--end-of-options', from, to)
      .split('\0')
      .filter(Boolean);
    return { output: { round: n, from, to, files, whole: !earlier, ...(data.spec && { requirements: requirementsOf(data) }) } };
  },

  candidate(data, { flags }) {
    if (data.kind !== 'audit') throw new RuleError('candidate is for an audit (--kind audit)');
    const ids = String(flags.findings ?? '').split(',').map((id) => id.trim()).filter(Boolean);
    const files = String(flags.files ?? '').split(',').map((file) => file.trim()).filter(Boolean);
    if (!flags.title || !ids.length || !flags.cost || !files.length || !['covered', 'partly', 'none'].includes(flags.pinning) || !['S', 'M', 'L'].includes(flags.size) || !['high', 'medium'].includes(flags.grade))
      throw new UsageError('candidate --title <text> --findings <id,id> --cost <text> --files <p,p> --pinning covered|partly|none --size S|M|L --grade high|medium');
    const taken = new Map((data.candidates ?? []).flatMap((candidate) => candidate.findings.map((id) => [id, candidate.id])));
    for (const id of ids) {
      const finding = data.findings.find((entry) => entry.id === id);
      if (!finding) throw new RuleError(`no finding ${id}`);
      if (finding.state !== 'open') throw new RuleError(`${id} is ${finding.state}${finding.dropped ? ` (${finding.dropped})` : ''}`);
      if (awaitingVote(finding)) throw new RuleError(`${id} awaits its vote`);
      if (isBug(finding)) throw new RuleError(`${id} is a bug (${finding.class}): it goes to /mochi:fix-bug, not to a candidate`);
      if (taken.has(id)) throw new RuleError(`${id} is already in ${taken.get(id)}`);
    }
    data.candidates ??= [];
    const id = `R-${Math.max(0, ...data.candidates.map((candidate) => Number(candidate.id.slice(2)))) + 1}`;
    data.candidates.push({ id, title: flags.title, findings: ids, cost: flags.cost, files, pinning: flags.pinning, size: flags.size, grade: flags.grade, state: 'open', reason: null });
    return { data, output: { id } };
  },

  mark(data, { flags, positional }) {
    if (data.kind !== 'audit') throw new RuleError('mark is for an audit (--kind audit)');
    const [id] = positional;
    const candidate = (data.candidates ?? []).find((entry) => entry.id === id);
    if (!candidate) throw new RuleError(`no candidate ${id}`);
    if (!(flags.state in CANDIDATE_STATES)) throw new UsageError('mark <R-n> --state open|planned|done|skipped [--reason <text>]');
    if (flags.state === 'skipped' && !flags.reason) throw new UsageError('a skipped candidate needs --reason');
    candidate.state = flags.state;
    candidate.reason = flags.reason ?? null;
    return { data, output: { id, state: candidate.state } };
  },

  answer(data, { flags, positional }) {
    const [id] = positional;
    const finding = data.findings.find((entry) => entry.id === id);
    if (!finding) throw new RuleError(`no finding ${id}`);
    if (!VERDICTS.includes(flags.verdict) || !flags.reason) throw new UsageError('answer <id> --verdict fixed|wrong|intentional|not-worth-it --reason <text>');
    const by = flags.by ?? 'builder';
    if (!['builder', 'user'].includes(by)) throw new UsageError('--by must be builder or user');
    checkAnswer(finding, flags.verdict, by);
    recordAnswer(finding, { verdict: flags.verdict, reason: flags.reason, evidence: flags.evidence ?? null, by });
    return { data, output: { id, state: finding.state, disagreement: finding.disagreement } };
  },

  picked(data, { flags }, context) {
    if (data.kind === 'audit') throw new RuleError('picked is for a review: an audit fixes nothing');
    const ids = String(flags.ids ?? '').split(',').map((id) => id.trim()).filter(Boolean);
    if (!ids.length) throw new UsageError('picked --ids <id,id>');
    const findings = ids.map((id) => {
      const finding = data.findings.find((entry) => entry.id === id);
      if (!finding) throw new RuleError(`no finding ${id}`);
      if (finding.state !== 'open') throw new RuleError(`${id} is ${finding.state}${finding.dropped ? ` (${finding.dropped})` : ''}`);
      if (awaitingVote(finding)) throw new RuleError(`${id} awaits its vote`);
      const { class: cls, tag, security, path, line, requirement, cites, claim, consequence, evidence, fix, instances } = finding;
      const votes = (finding.votes?.list ?? []).map(({ verdict, reason }) => ({ verdict, reason }));
      return { id, class: cls, tag, security, path, line, ...(requirement && { requirement }), ...(cites && { cites }), claim, consequence, evidence, fix, instances, votes };
    });
    return { output: { file: context.file, findings } };
  },

  judged(data, { positional }, context) {
    if (data.kind === 'audit') throw new RuleError('judged is for a review: an audit fixes nothing');
    const [given] = positional;
    if (!given || positional.length > 1) throw new UsageError('judged <builder step folder>');
    const step = stepFiles(given);
    const { folder, request, result } = step;
    if (request.role !== 'builder') throw new RuleError(`${folder}: role ${request.role} is not the builder`);
    refuseFailed([step]);
    if (result.status !== 'DONE' || result.verdict !== 'FINDINGS-JUDGED') throw new RuleError(`${folder}: ${result.status}${result.verdict ? ` ${result.verdict}` : ''}, not DONE with FINDINGS-JUDGED: nothing is recorded`);
    const named = request.params?.findings?.file;
    const real = (path) => {
      try {
        return realpathSync(path);
      } catch {
        return resolve(path);
      }
    };
    const sameFile = (a, b) => real(a.replace(/\.md$/, '.json')) === real(b);
    if (typeof named !== 'string' || !sameFile(isAbsolute(named) ? named : resolve(request.repo ?? context.root, named), context.file))
      throw new RuleError(`${folder}: its findings file is ${named}, not ${context.file}`);
    const ids = request.params?.findings?.ids ?? [];
    const verdicts = result.outputs?.findings ?? [];
    const changed = result.outputs?.changed ?? [];
    const problems = [];
    for (const entry of verdicts) if (!ids.includes(entry.id)) problems.push(`${entry.id} has a verdict but was not in the request`);
    for (const id of ids) if (!verdicts.some((entry) => entry.id === id)) problems.push(`${id} has no verdict`);
    // A fixed verdict stands only on a commit that landed.
    const uncommitted = changed.length
      ? gitRaw(context.root, 'status', '--porcelain', '--untracked-files=all', '--', ...changed).split('\n').filter(Boolean)
      : [];
    for (const entry of verdicts) {
      const finding = data.findings.find((candidate) => candidate.id === entry.id);
      if (!finding) {
        problems.push(`no finding ${entry.id}`);
        continue;
      }
      if (finding.state !== 'open') problems.push(`${entry.id} is ${finding.state}, not open`);
      if (!VERDICTS.includes(entry.verdict) || !entry.reason) problems.push(`${entry.id}: a verdict of ${VERDICTS.join(', ')} with a reason`);
      if (entry.verdict === 'fixed' && !changed.length) problems.push(`${entry.id} is fixed, but the builder changed no file`);
      try {
        checkAnswer(finding, entry.verdict, 'builder');
      } catch (error) {
        problems.push(error.message);
      }
    }
    if (verdicts.some((entry) => entry.verdict === 'fixed') && uncommitted.length)
      problems.push(`the fix is not committed: ${uncommitted.map((line) => line.slice(3)).join(', ')}`);
    if (problems.length) throw new RuleError(`${folder}: nothing is recorded: ${problems.join('; ')}`);
    const recorded = verdicts.map((entry) => {
      const finding = data.findings.find((candidate) => candidate.id === entry.id);
      recordAnswer(finding, { verdict: entry.verdict, reason: entry.reason, evidence: entry.evidence ?? null, by: 'builder' });
      return { id: entry.id, state: finding.state, disagreement: finding.disagreement };
    });
    return { data, output: { recorded } };
  },

  open(data, { flags }) {
    if (flags.tag && !TAGS.includes(flags.tag)) throw new UsageError('--tag must be important, pre-existing or nit');
    // A finding awaiting its vote is still open: it blocks until the vote
    // refutes it.
    const findings = data.findings
      .filter((finding) => finding.state === 'open' && (!flags.tag || finding.tag === flags.tag) && (!flags.area || finding.area === flags.area))
      .map((finding) => (awaitingVote(finding) ? { ...finding, awaiting: 'the vote' } : finding));
    return { output: { findings } };
  },

  render(data, _parsed, context) {
    if (data.kind === 'audit') return renderAudit(data, context);
    const open = data.findings.filter((finding) => finding.state === 'open');
    const count = (tag) => open.filter((finding) => finding.tag === tag).length;
    const areaNames = [...new Set([...data.areas.map((area) => area.name), ...data.findings.map((finding) => finding.area)])];
    const stateOf = (name) => AREA_STATES[data.areas.find((area) => area.name === name)?.state ?? 'pending'];
    const label = (finding) => `${finding.tag[0].toUpperCase()}${finding.tag.slice(1)}${finding.security ? ' (security)' : ''}`;
    const line = (finding) => {
      const box = finding.state === 'fixed' ? '[x]' : finding.state === 'open' ? '[ ]' : '[~]';
      let text = `- ${box} ${finding.id} ${label(finding)}  ${whereOf(finding)} — ${finding.claim}${finding.fix ? ` Fix: ${finding.fix}` : ''}`;
      if (finding.requirement) text += ` (requirement: "${finding.requirement}")`;
      if (alsoAt(finding)) text += ` (also at ${alsoAt(finding)})`;
      if (finding.cites) text += ` (${finding.class === PATTERN ? 'pattern' : 'rule'}: ${finding.cites.join(', ')})`;
      if (finding['line-from'] !== undefined) text += ` (cited :${finding['line-from']}, a position in the diff)`;
      if (finding['line-note']) text += ` (${finding['line-note']})`;
      if (finding.state === 'open' && awaitingVote(finding)) text += ' (awaiting the vote)';
      // A confirming vote that ran the tests with the mutant says so.
      if (finding.votes?.list?.some((vote) => vote.verdict === 'CONFIRMED' && String(vote.reason ?? '').startsWith('prove-test: before pass, after pass')))
        text += ' (proven by running the tests)';
      if (finding.state === 'fixed') text += ` (fixed${finding.answer?.by === 'user' ? ': user' : ''})`;
      if (finding.state === 'skipped') text += ` (skipped: ${finding.answer.verdict}, ${finding.answer.by} — ${finding.answer.reason})`;
      if (finding.state === 'dropped') text += ` (dropped: ${finding.dropped})`;
      if (finding['fixed-before']) text += ` (again after ${finding['fixed-before']} was fixed)`;
      if (finding.disagreement) text += ` ⚠ disagreement: the builder says wrong, the vote confirmed ${finding.votes.confirmed}–${finding.votes.refuted}`;
      if (finding.posted) text += ` (posted: ${finding.posted})`;
      return text;
    };
    const parts = [
      `# Review: ${data.title ?? data.id}`,
      ...reviewedBy(data, context),
      `Base: ${data.base} · Depth: ${data.depth} · Areas: ${areaNames.map((name) => `${name}${stateOf(name)}`).join(', ') || 'none yet'}`,
      `Open: important ${count('important')} · pre-existing ${count('pre-existing')} · nit ${count('nit')}`,
      ...(data.spec ? [specLine(data)] : []),
    ];
    for (const name of areaNames) {
      const findings = data.findings.filter((finding) => finding.area === name);
      if (findings.length) parts.push('', `## ${name}`, ...findings.map(line));
    }
    if (data.spec?.met.length) parts.push('', '## Requirements met', ...data.spec.met.map(({ requirement, evidence }) => `- ${requirement}${evidence ? ` (${evidence})` : ''}`));
    const target = context.file.replace(/\.json$/, '.md');
    writeFileSync(target, `${parts.join('\n')}\n`);
    return { output: target, plain: true };
  },

  comments(data, { flags }, context) {
    if (data.kind === 'audit') throw new RuleError('comments is for a review, not an audit');
    if (!flags.pr) throw new UsageError('comments --pr <n> [--ids <id,id>] [--head <sha>]');
    const ids = flags.ids ? flags.ids.split(',').map((id) => id.trim()) : null;
    const unknown = (ids ?? []).filter((id) => !data.findings.some((finding) => finding.id === id));
    if (unknown.length) throw new RuleError(`no finding ${unknown.join(', ')}`);
    const chosen = data.findings.filter((finding) =>
      ids ? ids.includes(finding.id) && (finding.state === 'open' || (finding.state === 'fixed' && !finding.posted)) : finding.state === 'open' && !awaitingVote(finding) && !finding.posted,
    );
    const head = flags.head ? commitOf(context.root, flags.head, '--head') : (data.head ?? 'HEAD');
    const shown = context.shownIn(data.base, head);
    const placed = chosen.map((finding) => ({ finding, line: finding.line && context.lineIn(data.rounds.find(({ n }) => n === finding.round)?.reviewed?.tree, head, finding) }));
    const notInHead = placed.filter(({ finding, line }) => finding.line && line === null).map(({ finding }) => finding.id);
    const entries = placed.filter(({ finding }) => !notInHead.includes(finding.id)).map(({ finding, line }) => ({
      id: finding.id,
      path: finding.path,
      line,
      body: [
        `**${finding.tag[0].toUpperCase()}${finding.tag.slice(1)}${finding.security ? ' (security)' : ''}**: ${finding.claim}`,
        finding.requirement && `Requirement: "${finding.requirement}"`,
        alsoAt(finding) && `Also at: ${alsoAt(finding)}`,
        finding.cites && `${finding.class === PATTERN ? 'Examples' : 'Rule'}: ${finding.cites.join(', ')}`,
        finding.consequence,
        finding.evidence && `Evidence: ${finding.evidence}`,
        finding.fix && `Fix: ${finding.fix}`,
        `<sub>${finding.id}</sub>`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    }));
    const inline = ({ path, line }) => Boolean(shown?.get(path)?.has(line));
    return { output: { pr: Number(flags.pr), comments: entries.filter(inline), body: entries.filter((entry) => !inline(entry)), 'not-in-head': notInHead } };
  },

  posted(data, { flags, positional }) {
    if (data.kind === 'audit') throw new RuleError('posted is for a review, not an audit');
    if (!positional.length || !flags.comment) throw new UsageError('posted <finding id>... --comment <url>');
    for (const id of positional) {
      const finding = data.findings.find((entry) => entry.id === id);
      if (!finding) throw new RuleError(`no finding ${id}`);
      finding.posted = flags.comment;
    }
    return { data, output: { posted: positional } };
  },
};

// An audit: its bugs, its candidates in rank order, and the rest for later.
// Only a finding that its vote confirmed, or a nit that needs none, is
// listed; one that awaits its vote says so, and a dropped one is named.
const renderAudit = (data, context) => {
  const box = (finding) => (finding.state === 'fixed' ? '[x]' : finding.state === 'open' ? '[ ]' : '[~]');
  const where = (finding) => `${finding.path}${finding.line ? `:${finding.line}` : ''}`;
  const shown = data.findings.filter((finding) => finding.state !== 'dropped');
  const grouped = new Set((data.candidates ?? []).flatMap((candidate) => candidate.findings));
  // A finding that still awaits its vote is unverified: it goes under Later,
  // also when its class is a bug, and no candidate can take it.
  const bugs = shown.filter((finding) => isBug(finding) && !awaitingVote(finding));
  const later = shown.filter((finding) => (awaitingVote(finding) || !isBug(finding)) && !grouped.has(finding.id));
  const bugGrade = (finding) => (finding.security ? GRADES.critical : GRADES.high);
  const note = (finding) => (awaitingVote(finding) ? ' (unverified: not voted)' : finding.state === 'skipped' ? ` (skipped: ${finding.answer.reason})` : '');
  const size = { S: 0, M: 1, L: 2 };
  const candidates = [...(data.candidates ?? [])].sort((a, b) => Number(a.grade !== 'high') - Number(b.grade !== 'high') || size[a.size] - size[b.size] || Number(a.id.slice(2)) - Number(b.id.slice(2)));
  const isOpen = (state) => state === 'open' || state === 'planned';
  const counts = {
    critical: bugs.filter((finding) => finding.state === 'open' && finding.security).length,
    high: bugs.filter((finding) => finding.state === 'open' && !finding.security).length + candidates.filter((candidate) => isOpen(candidate.state) && candidate.grade === 'high').length,
    medium: candidates.filter((candidate) => isOpen(candidate.state) && candidate.grade === 'medium').length,
    minor: later.filter((finding) => finding.state === 'open').length,
  };
  const parts = [
    `# Refactor audit: ${data.title ?? data.id}`,
    `Base: ${String(data.base).slice(0, 7)} · Goal: ${data.goal ?? 'general health'}`,
    `Open: 🔴 ${counts.critical} · 🟠 ${counts.high} · 🟡 ${counts.medium} · 🔵 ${counts.minor}`,
  ];
  if (bugs.length) parts.push('', '## Bugs, for /mochi:fix-bug', ...bugs.map((finding) => `- ${box(finding)} ${finding.id} ${bugGrade(finding)}  ${where(finding)} — ${finding.claim}${note(finding)}`));
  if (candidates.length)
    parts.push(
      '',
      '## Candidates',
      ...candidates.map(
        (candidate) =>
          `- ${CANDIDATE_STATES[candidate.state]} ${candidate.id} ${GRADES[candidate.grade]} · ${candidate.size}  ${candidate.title} — ${candidate.cost} Files: ${candidate.files.join(', ')}. Pinning: ${candidate.pinning}. Findings: ${candidate.findings.join(', ')}.${candidate.reason ? ` (${candidate.state}: ${candidate.reason})` : ''}`,
      ),
    );
  if (later.length) parts.push('', '## Later', ...later.map((finding) => `- ${box(finding)} ${finding.id} ${GRADES.minor}  ${where(finding)} — ${finding.claim}${note(finding)}`));
  const dropped = data.findings.filter((finding) => finding.state === 'dropped');
  if (dropped.length) parts.push('', '## Dropped', ...dropped.map((finding) => `- ${finding.id} ${where(finding)} — ${finding.claim} (${finding.dropped})`));
  const target = context.file.replace(/\.json$/, '.md');
  writeFileSync(target, `${parts.join('\n')}\n`);
  return { output: target, plain: true };
};

// The rules of an answer, before anything is recorded.
const checkAnswer = (finding, verdict, by) => {
  if (finding.state === 'dropped') throw new RuleError(`${finding.id} is dropped (${finding.dropped})`);
  if (finding.security && by === 'builder' && ['intentional', 'not-worth-it'].includes(verdict))
    throw new RuleError(`${finding.id} is a security finding: only the user can close it as ${verdict} (--by user)`);
};
const recordAnswer = (finding, answer) => {
  finding.answer = answer;
  finding.state = answer.verdict === 'fixed' ? 'fixed' : 'skipped';
  finding.disagreement = answer.by === 'builder' && answer.verdict === 'wrong' && finding.votes?.decided === 'confirmed';
};

// One command at a time on a file: the verifiers and the finders run in
// parallel, and a read-change-write that overlaps another loses its votes.
const locked = (path, fn) => {
  const lock = `${path}.lock`;
  const until = Date.now() + 10_000;
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx'));
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() > until) throw new RuleError(`${lock} is held by another command; remove it if no command runs`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lock, { force: true });
  }
};

// The added lines of the whole change against the base: <base>...<head>,
// or without a head the working tree against the merge base, plus untracked
// files. Null when git cannot tell.
const changeLines = (root) => (base, head) => {
  try {
    const git = (...argv) => execFileSync('git', ['-c', 'core.quotePath=false', ...argv], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
    if (typeof base !== 'string' || base.startsWith('-') || (head && (typeof head !== 'string' || head.startsWith('-')))) return null;
    if (head) return addedLines(git('diff', '--no-color', '--no-ext-diff', '--no-renames', '--unified=0', '--end-of-options', `${base}...${head}`));
    const lines = addedLines(git('diff', '--no-color', '--no-ext-diff', '--no-renames', '--unified=0', '--end-of-options', git('merge-base', '--end-of-options', base, 'HEAD').trim()));
    for (const path of git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean)) {
      const text = readFileSync(join(root, path), 'utf8').replace(/\n$/, '');
      lines.set(path, new Map(text.split('\n').map((line, index) => [index + 1, line])));
    }
    return lines;
  } catch {
    return null;
  }
};

// The lines that a pull request's diff shows on its new side, from the merge
// base to its head, with the three context lines that GitHub shows and, as
// there, only the changed hunks of a renamed file. Null when git cannot tell.
const shownIn = (root) => (base, head) => {
  try {
    return shownLines(gitRaw(root, '-c', 'diff.interHunkContext=0', 'diff', '--no-color', '--no-ext-diff', '--find-renames', '--unified=3', '--end-of-options', `${commitOf(root, base, 'the base')}...${commitOf(root, head, 'the head')}`));
  } catch {
    return null;
  }
};

// The line of a finding in the head's tree, from its line in the tree that
// its round reviewed. Null when the head lacks it. A round that recorded no
// tree, or a git failure, leaves the line as it is.
const lineIn = (root) => (tree, head, { path, line }) => {
  try {
    if (!tree) return line;
    return movedLine(gitRaw(root, '-c', 'diff.interHunkContext=0', 'diff', '--no-color', '--no-ext-diff', '--no-renames', '--unified=0', '--end-of-options', objectId(tree, "the round's tree"), commitOf(root, head, 'the head'), '--', `:(literal)${path}`), path, line);
  } catch {
    return line;
  }
};

const run = (argv, cwd = process.cwd()) => {
  const parsed = parse(argv);
  const handler = commands[parsed.command];
  if (!handler) throw new UsageError(`unknown command ${parsed.command}`);
  const root = repoRoot(parsed.flags.repo ? resolve(parsed.flags.repo) : cwd);
  // Before any read or rename: a .mochi/ that a change brought (tracked, or
  // a link to elsewhere) could hold a planted findings file or step folder.
  const hostile = hostileState(root, '.mochi', '.mochi/reviews');
  if (hostile) throw new RuleError(`.mochi/ is not the kit's own (${hostile}): no findings file or step folder is read from it`);
  const dir = join(root, '.mochi/reviews');
  const { kind } = parsed.flags;
  let file = findFile(dir, parsed.flags.id, kind);
  let moved = null;
  if (!file && parsed.command === 'init' && parsed.flags.from && kind === 'review') {
    const earlier = findFile(dir, parsed.flags.from);
    if (earlier) {
      file = join(dir, `${basename(earlier).slice(0, PREFIX)}${parsed.flags.id}.json`);
      renameSync(earlier, file);
      const markdown = earlier.replace(/\.json$/, '.md');
      if (existsSync(markdown)) renameSync(markdown, file.replace(/\.json$/, '.md'));
      const data = readJson(file);
      data.id = parsed.flags.id;
      save(file, data);
      moved = parsed.flags.from;
    }
  }
  if (!file && parsed.command !== 'init') throw new RuleError(`no findings file for ${parsed.flags.id}: run init first`);
  const ignored = () => {
    try {
      execFileSync('git', ['check-ignore', '-q', '.mochi/reviews/'], { cwd: root, stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };
  const target = file ?? join(dir, `${KINDS[kind]}${today()}-${parsed.flags.id}.json`);
  // An audit file from before the JSON format: kept, and named. When it has
  // today's date, it moves aside so that render does not overwrite it.
  let old = null;
  if (!file && kind === 'audit' && parsed.command === 'init') {
    old = findFile(dir, parsed.flags.id, 'audit', '.md');
    if (old && old === target.replace(/\.json$/, '.md')) {
      const aside = old.replace(/\.md$/, '.old.md');
      renameSync(old, aside);
      old = aside;
    }
  }
  // .mochi/.gitignore too, so that git never shows the findings file.
  const unsafe = ensureState(root, 'reviews');
  if (unsafe) throw new RuleError(`.mochi/ is not the kit's own (${unsafe}): no findings file is written`);
  return locked(target, () => {
    const data = file ? readJson(file) : null;
    const context = { root, file: target, old, ignored: parsed.command === 'init' ? ignored() : undefined, changeLines: changeLines(root), shownIn: shownIn(root), lineIn: lineIn(root) };
    const { data: changed, output, plain } = handler(data, parsed, context);
    if (changed) save(target, changed);
    if (moved && output && typeof output === 'object') output.moved = moved;
    return plain ? output : JSON.stringify(output, null, 2);
  });
};

try {
  console.log(run(process.argv.slice(2)));
} catch (error) {
  console.error(`findings-file: ${error.message}`);
  process.exit(error instanceof UsageError ? 2 : 1);
}

#!/usr/bin/env node
// Scores one kept run of the review benchmark (plugins/mochi/benchmarks/)
// against its key, and prints one TSV line. Developer tooling: no skill runs
// it.
//
//   node scripts/review-bench-score.mjs <run dir> [--result <aggregate.json>]
//        [--key <key.json>] [--label <text>] [--header]
//   node scripts/review-bench-score.mjs save <kept dir> --to <run dir>
//        [--result <aggregate.json>]
//
// A kept dir is the folder that `claude plugin eval --keep-temp` names
// (`kept /private/tmp/e-…`). Open it first with
// `chmod 700 <kept dir> <kept dir>/sealed`; this script only reads files and
// never runs git there. It reads the trace (out/trace.jsonl) and the findings
// file's JSON (sealed/home/cwd/.mochi/reviews/REV-*-<review id>.json), not the
// rendered Markdown. The system cleans /private/tmp, so `save` copies what
// the score reads to a folder that stays: trace.jsonl, findings.json and
// result.json (the run's own record of the --result JSON). A saved folder
// scores like a kept one, with its result.json when no --result is given.
//
// For each key entry, the best state of a finding whose `line` is in the
// entry's range, or in one of its `also` sites (the fix site, the docs it
// breaks, a caller, a test that hides it): confirmed (the vote confirmed it, or a tool raised it),
// awaiting (no decided vote: a run cut off, a widened vote left unfinished,
// or a flood stop in a run from before the review dropped it), refuted (dropped
// by the vote), dropped (merged or capped), or raised (a finding there that is
// not Important). Raised recall counts any of these; confirmed recall counts
// confirmed Important findings only. A trap fails on a confirmed Important
// finding, holds when its findings were refuted or there was none, and is
// awaiting while one still waits for the vote. A finding that only an
// `instances` entry, or a line within 3 of a site, puts there is a near miss:
// listed apart, neither a hit nor a false positive. The key's `known` entries
// are real bugs that are not seeded: a hit there is listed, and is neither
// recall nor a false positive. False positives are the other confirmed
// Important findings; the awaiting ones are counted apart. past_eof counts
// the kept Important findings (confirmed or awaiting) whose line is past the
// end of its file in the case's tree (branch/ over base/, next to the key):
// a finding that points nowhere stays a false positive, and this number
// shows how many there are. line_fixed counts the kept Important findings
// that the merge's line guard touched (`line-from` or `line-note`): the guard
// keeps past_eof at 0 by itself, so this column, near 0, is what shows that
// the roles cite the right line on their own. A cost or a duration that no source gives prints
// as "unknown".
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_KEY = join(ROOT, 'plugins/mochi/benchmarks/review-finds-the-seeded-bugs-in-a-large-branch/key.json');
const NEAR = 3;
const RANK = { confirmed: 5, awaiting: 4, refuted: 3, dropped: 2, raised: 1, missed: 0 };

export const COLUMNS = [
  'label', 'model', 'ended', 'raised', 'raised_ids', 'confirmed', 'confirmed_ids', 'bug_states',
  'traps_held', 'trap_states', 'fp_confirmed', 'fp_locations', 'fp_awaiting', 'past_eof', 'line_fixed', 'near_misses', 'known_hits',
  'agents', 'agents_by_role', 'cost_usd', 'duration_s', 'flood',
];

class UsageError extends Error {}

const readJsonLines = (path) =>
  readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });

// The state of one finding, as the vote left it.
export const stateOf = (finding) => {
  if (finding.state === 'dropped') return String(finding.dropped ?? '').startsWith('refuted by the vote') ? 'refuted' : 'dropped';
  // A widened vote may still make it Important: it is not decided yet.
  if (finding.state === 'open' && finding.votes?.widened && !finding.votes.decided) return 'awaiting';
  if (finding.tag !== 'important') return 'raised';
  if (finding.source === 'tool' || finding.votes?.decided === 'confirmed') return 'confirmed';
  return 'awaiting';
};

const inRange = (line, [from, to]) => Number.isInteger(line) && line >= from && line <= to;
const instanceLines = (finding) =>
  (finding.instances ?? []).flatMap((instance) => {
    const match = String(instance).match(/^(.*):(\d+)$/);
    return match && match[1] === finding.path ? [Number(match[2])] : [];
  });
// The places a key entry accepts: its range, then its `also` sites.
const sitesOf = (entry) => [{ path: entry.path, lines: entry.lines }, ...(entry.also ?? [])];
const hits = (finding, entry) => sitesOf(entry).some((site) => finding.path === site.path && inRange(finding.line, site.lines));
const nearMiss = (finding, entry) =>
  !hits(finding, entry) &&
  sitesOf(entry).some(
    (site) =>
      finding.path === site.path &&
      (instanceLines(finding).some((line) => inRange(line, site.lines)) || inRange(finding.line, [site.lines[0] - NEAR, site.lines[1] + NEAR])),
  );

const best = (states) => states.reduce((top, state) => (RANK[state] > RANK[top] ? state : top), 'missed');

// Role and model/effort of each agent the run started, from the trace.
export const agentsOf = (trace) => {
  const started = trace.filter((entry) => entry.type === 'system' && entry.subtype === 'task_started' && entry.task_type !== 'local_bash');
  const launches = started.length
    ? started.map((entry) => ({ type: entry.subagent_type, description: entry.description }))
    : trace.flatMap((entry) =>
        entry.type === 'assistant'
          ? (entry.message?.content ?? [])
              .filter((part) => part.type === 'tool_use' && part.name === 'Agent')
              .map((part) => ({ type: part.input?.subagent_type, description: part.input?.description }))
          : [],
      );
  const roles = new Map();
  for (const { type, description } of launches) {
    const text = String(description ?? '');
    const role = String(type ?? '').replace(/^mochi:/, '') || text.split(/[\s(—]/)[0] || 'agent';
    const spec = text.match(/\(([a-z]+\/[a-z]+)\)/)?.[1] ?? '?';
    const entry = roles.get(role) ?? { count: 0, specs: new Map() };
    entry.count += 1;
    entry.specs.set(spec, (entry.specs.get(spec) ?? 0) + 1);
    roles.set(role, entry);
  }
  return roles;
};

const formatAgents = (roles) =>
  [...roles]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([role, { count, specs }]) => `${role}=${count} (${[...specs].map(([spec, n]) => `${spec} ${n}`).join(', ')})`)
    .join('; ') || 'none';

const toolResultTexts = (trace) =>
  trace.flatMap((entry) =>
    entry.type === 'user'
      ? (Array.isArray(entry.message?.content) ? entry.message.content : [])
          .filter((part) => part.type === 'tool_result')
          .flatMap((part) => (typeof part.content === 'string' ? [part.content] : (part.content ?? []).map((item) => item.text ?? '')))
      : [],
  );

export const floodOf = (trace) => {
  const text = toolResultTexts(trace).find((content) => /"flood"\s*:\s*true/.test(content));
  if (!text) return 'no';
  const important = text.match(/"important"\s*:\s*(\d+)/)?.[1];
  return important ? `yes (${important} important)` : 'yes';
};

const lastResult = (trace) => trace.filter((entry) => entry.type === 'result').at(-1);

const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
};

const runOf = (result, kept) => {
  const runs = (result?.cases ?? []).flatMap((entry) => Object.values(entry.arms ?? {}).flat());
  return runs.find((run) => run.tracePath && real(run.tracePath).startsWith(`${real(kept)}/`)) ?? (runs.length === 1 ? runs[0] : undefined);
};

const findingsFile = (cwd, reviewId) => {
  const dir = join(cwd, '.mochi/reviews');
  if (!existsSync(dir)) return null;
  const names = readdirSync(dir).filter((name) => name.startsWith('REV-') && name.endsWith(`-${reviewId}.json`)).sort();
  return names.length ? join(dir, names.at(-1)) : null;
};

// Where a run's data is: a saved folder (trace.jsonl at its top) or a kept
// one.
const sourcesOf = (dir, key) => {
  if (existsSync(join(dir, 'trace.jsonl'))) {
    const findings = join(dir, 'findings.json');
    const result = join(dir, 'result.json');
    return { saved: true, trace: join(dir, 'trace.jsonl'), findings: existsSync(findings) ? findings : null, result: existsSync(result) ? result : null };
  }
  return { saved: false, trace: join(dir, 'out/trace.jsonl'), findings: findingsFile(join(dir, 'sealed/home/cwd'), key['review-id']), result: null };
};

// The line count of a file as the run saw it: the branch's copy, else the
// base's. Null when the case has neither, or when no case folder is known.
const lineCount = (caseDir, path) => {
  if (!caseDir) return null;
  for (const tree of ['branch', 'base']) {
    const file = join(caseDir, tree, path);
    if (existsSync(file)) return readFileSync(file, 'utf8').replace(/\n$/, '').split('\n').length;
  }
  return null;
};

export const score = ({ kept, key, result, label, caseDir }) => {
  const sources = sourcesOf(kept, key);
  const trace = readJsonLines(sources.trace);
  const file = sources.findings;
  result ??= sources.result ? JSON.parse(readFileSync(sources.result, 'utf8')) : undefined;
  const findings = file ? JSON.parse(readFileSync(file, 'utf8')).findings ?? [] : [];
  const states = (entry) => findings.filter((finding) => hits(finding, entry)).map(stateOf);

  const bugs = key.bugs.map((entry) => ({ id: entry.id, state: best(states(entry)) }));
  const raised = bugs.filter((bug) => bug.state !== 'missed');
  const confirmed = bugs.filter((bug) => bug.state === 'confirmed');
  const traps = key.traps.map((entry) => ({ id: entry.id, state: best(states(entry)) }));
  const held = traps.filter((trap) => !['confirmed', 'awaiting'].includes(trap.state));

  const known = key.known ?? [];
  const entries = [...key.bugs, ...key.traps, ...known];
  const where = (finding) => `${finding.path}:${finding.line ?? '?'}`;
  const near = entries.flatMap((entry) => findings.filter((finding) => nearMiss(finding, entry)).map((finding) => ({ entry, finding })));
  const unkeyed = findings.filter(
    (finding) => finding.tag === 'important' && !entries.some((entry) => hits(finding, entry)) && !near.some((miss) => miss.finding === finding),
  );
  const fpConfirmed = unkeyed.filter((finding) => stateOf(finding) === 'confirmed');
  const fpAwaiting = unkeyed.filter((finding) => stateOf(finding) === 'awaiting');
  const pastEof = findings.filter((finding) => {
    if (finding.tag !== 'important' || !['confirmed', 'awaiting'].includes(stateOf(finding))) return false;
    const count = lineCount(caseDir, finding.path);
    return count !== null && Number.isInteger(finding.line) && finding.line > count;
  });
  const lineFixed = findings.filter(
    (finding) => finding.tag === 'important' && ['confirmed', 'awaiting'].includes(stateOf(finding)) && (finding['line-from'] !== undefined || finding['line-note']),
  );
  const knownHits = known.flatMap((entry) => findings.filter((finding) => hits(finding, entry)).map((finding) => `${entry.id}@${where(finding)}=${stateOf(finding)}`));

  const end = lastResult(trace);
  const run = runOf(result, kept);
  const awaiting = findings.filter((finding) => stateOf(finding) === 'awaiting').length;
  const how = run?.error ? `error: ${String(run.error).split('\n')[0]}` : end ? `${end.subtype}${end.terminal_reason ? `/${end.terminal_reason}` : ''}` : 'no result';
  const ended = `${how}${file ? '' : '; no findings file'}; awaiting=${awaiting}`;

  const roles = agentsOf(trace);
  const total = [...roles.values()].reduce((sum, entry) => sum + entry.count, 0);
  const byType = end?.subagent_stats?.spawned;
  const agents = Number.isInteger(byType) && byType !== total ? `${total} (trace says ${byType})` : String(total);
  const results = trace.filter((entry) => entry.type === 'result');
  const traceCost = results.some((entry) => typeof entry.total_cost_usd === 'number') ? Math.max(...results.map((entry) => entry.total_cost_usd ?? 0)) : undefined;
  const traceDuration = results.some((entry) => typeof entry.duration_ms === 'number')
    ? Math.round(results.reduce((sum, entry) => sum + (entry.duration_ms ?? 0), 0) / 1000)
    : undefined;
  const cost = typeof run?.costUsd === 'number' ? run.costUsd : traceCost;
  const duration = typeof run?.durationSeconds === 'number' ? run.durationSeconds : traceDuration;
  const model = trace.find((entry) => entry.type === 'system' && entry.subtype === 'init')?.model ?? '?';
  const ids = (list) => list.map((entry) => entry.id).join(',') || '-';
  const list = (items) => items.join(',') || '-';

  return {
    label: label ?? kept.split('/').filter(Boolean).at(-1),
    model,
    ended,
    raised: `${raised.length}/${bugs.length}`,
    raised_ids: ids(raised),
    confirmed: `${confirmed.length}/${bugs.length}`,
    confirmed_ids: ids(confirmed),
    bug_states: bugs.map((bug) => `${bug.id}=${bug.state}`).join(','),
    traps_held: `${held.length}/${traps.length}`,
    trap_states: traps.map((trap) => `${trap.id}=${trap.state}`).join(','),
    fp_confirmed: String(fpConfirmed.length),
    fp_locations: list(fpConfirmed.map(where)),
    fp_awaiting: String(fpAwaiting.length),
    past_eof: caseDir ? String(pastEof.length) : 'unknown',
    line_fixed: String(lineFixed.length),
    near_misses: list(near.map(({ entry, finding }) => `${entry.id}@${where(finding)}`)),
    known_hits: list(knownHits),
    agents,
    agents_by_role: formatAgents(roles),
    cost_usd: cost === undefined ? 'unknown' : Number(cost).toFixed(2),
    duration_s: duration === undefined ? 'unknown' : String(duration),
    flood: floodOf(trace),
  };
};

const parse = (argv) => {
  const options = { header: false, save: argv[0] === 'save' };
  const positional = [];
  for (let at = options.save ? 1 : 0; at < argv.length; at++) {
    const arg = argv[at];
    if (arg === '--header') options.header = true;
    else if (['--result', '--key', '--label', '--to'].includes(arg)) {
      if (argv[at + 1] === undefined) throw new UsageError(`${arg} needs a value`);
      options[arg.slice(2)] = argv[++at];
    } else if (arg.startsWith('--')) throw new UsageError(`unknown option ${arg}`);
    else positional.push(arg);
  }
  if (positional.length !== 1) throw new UsageError('give one run folder');
  if (options.save && !options.to) throw new UsageError('save needs --to <run dir>');
  return { ...options, kept: real(positional[0]) };
};

// Copies what the score reads from a kept folder to a folder that stays.
// It never writes over a saved run.
const save = (options, key) => {
  const sources = sourcesOf(options.kept, key);
  const to = resolve(options.to);
  if (existsSync(join(to, 'trace.jsonl'))) {
    console.error(`${to} already holds a saved run: give a new folder.`);
    return 1;
  }
  mkdirSync(to, { recursive: true });
  copyFileSync(sources.trace, join(to, 'trace.jsonl'));
  if (sources.findings) copyFileSync(sources.findings, join(to, 'findings.json'));
  if (options.result) {
    const aggregate = JSON.parse(readFileSync(options.result, 'utf8'));
    const run = runOf(aggregate, options.kept);
    if (!run) {
      console.error(`${options.result} has no run whose trace is in ${options.kept}.`);
      return 1;
    }
    writeFileSync(join(to, 'result.json'), `${JSON.stringify({ ...aggregate, cases: [{ arms: { with: [run] } }] }, null, 2)}\n`);
  }
  console.log(`saved ${['trace.jsonl', sources.findings && 'findings.json', options.result && 'result.json'].filter(Boolean).join(', ')} to ${to}`);
  return 0;
};

const main = (argv) => {
  const options = parse(argv);
  const key = JSON.parse(readFileSync(options.key ?? DEFAULT_KEY, 'utf8'));
  const saved = sourcesOf(options.kept, key).saved;
  if (saved && options.save) {
    console.error(`${options.kept} is a saved run already.`);
    return 1;
  }
  if (!saved) {
    const problem = keptProblem(options.kept);
    if (problem) {
      console.error(problem);
      return 1;
    }
  }
  const tracePath = sourcesOf(options.kept, key).trace;
  if (!existsSync(tracePath) || readJsonLines(tracePath).length === 0) {
    console.error(`${options.kept} has no run data: ${tracePath} is missing or empty.`);
    return 1;
  }
  if (options.save) return save(options, key);
  const result = options.result ? JSON.parse(readFileSync(options.result, 'utf8')) : undefined;
  const row = score({ kept: options.kept, key, result, label: options.label, caseDir: dirname(real(options.key ?? DEFAULT_KEY)) });
  if (options.header) console.log(COLUMNS.join('\t'));
  console.log(COLUMNS.map((column) => String(row[column]).replace(/\s*[\t\n]\s*/g, ' ')).join('\t'));
  return 0;
};

// Why a kept folder cannot be read yet, or null.
const keptProblem = (kept) => {
  try {
    readdirSync(join(kept, 'sealed'));
    return null;
  } catch (error) {
    if (error.code === 'EACCES') return `${kept} is still sealed: run chmod 700 ${kept} ${kept}/sealed first.`;
    if (error.code === 'ENOENT') return `${kept} has no sealed/ folder: give the folder that --keep-temp named, or a saved run.`;
    throw error;
  }
};

// Real paths on both sides: on macOS /tmp and $TMPDIR are symlinks into
// /private, and import.meta.url is the real path.
const isMain = () => {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};

if (isMain()) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  }
}

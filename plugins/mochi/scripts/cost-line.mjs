// The cost line that ends a flow (build, review, refactor, fix-bug, pr): the
// agents that it ran, by role and model, and the review depth when a review
// ran. No dollar figure: the counts come from the step folders.
//
//   node cost-line.mjs --start
//        prints the time to give --since: run it when the flow starts.
//   node cost-line.mjs --since <time> [--repo <path>] [--depth <d>]
//        [--capped <d>] [--also <role>=<model>]... [<run folder>...]
//
// It counts each step folder under <repo>/.mochi/runs/ (or under the given
// run folders) whose spawn.json was created at or after --since, so that a
// flow that shares a run folder with an earlier one (pr after build, a
// resumed build) counts only its own steps. The model is spawn.json's, else
// a fixed role's roles.json model, else "session" (a routed role started
// with no model runs on the session's). --also adds an agent that started
// without a step folder, such as an audit reviewer or the bar-raiser, with
// "session" for one that inherits the session's model.
//
// <repo> is --repo, else the git toplevel of the current folder, as the
// skills give role-step: run from a subfolder, it still finds the steps.
//
// Prints one line and exits 0. Wrong arguments exit 2.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROLES = fileURLToPath(new URL('../roles.json', import.meta.url));
const DEPTHS = ['quick', 'standard', 'deep'];

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};
const folders = (dir) => (existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)).filter((path) => statSync(path).isDirectory()) : []);

// The agents of the step folders created since `since`, plus `also`, as
// [{ role, model }].
export const agentsSince = ({ since, runs, also = [] }, rolesPath = ROLES) => {
  const roles = readJson(rolesPath)?.roles ?? {};
  const from = Date.parse(since);
  const found = [];
  for (const run of runs)
    for (const step of folders(run)) {
      const spawn = readJson(join(step, 'spawn.json'));
      const request = readJson(join(step, 'request.json'));
      if (!spawn || !request?.role || !(Date.parse(spawn.created) >= from)) continue;
      const entry = roles[request.role];
      const model = spawn.model ?? (entry?.kind === 'fixed' ? `${entry.model}/${entry.effort}` : 'session');
      found.push({ role: request.role, model });
    }
  return [...found, ...also];
};

// "Agents: 4 — finder 2 (sonnet/high, sonnet/medium), verifier 2
// (sonnet/medium 2) · depth standard, capped from deep"
export const costLine = (agents, { depth = null, capped = null } = {}) => {
  const byRole = new Map();
  for (const { role, model } of agents) {
    if (!byRole.has(role)) byRole.set(role, new Map());
    const models = byRole.get(role);
    models.set(model, (models.get(model) ?? 0) + 1);
  }
  const parts = [...byRole].map(([role, models]) => {
    const count = [...models.values()].reduce((sum, n) => sum + n, 0);
    const list = [...models].map(([model, n]) => (n > 1 ? `${model} ${n}` : model)).join(', ');
    return `${role} ${count} (${list})`;
  });
  const head = agents.length ? `Agents: ${agents.length} — ${parts.join(', ')}` : 'Agents: none';
  if (!depth) return head;
  return `${head} · depth ${depth}${capped ? `, capped from ${capped}` : ''}`;
};

const parse = (argv) => {
  const options = { runs: [], also: [] };
  for (let at = 0; at < argv.length; at++) {
    const flag = argv[at];
    const value = () => {
      const next = argv[++at];
      if (next === undefined || next.startsWith('--')) throw new Error(`${flag} needs a value`);
      return next;
    };
    if (flag === '--start') options.start = true;
    else if (flag === '--since') options.since = value();
    else if (flag === '--repo') options.repo = value();
    else if (flag === '--depth') options.depth = value();
    else if (flag === '--capped') options.capped = value();
    else if (flag === '--also') {
      const [role, model] = value().split('=');
      if (!role || !model) throw new Error('--also takes <role>=<model>');
      options.also.push({ role, model });
    } else if (flag.startsWith('--')) throw new Error(`unknown argument ${flag}`);
    else options.runs.push(flag);
  }
  if (options.start) return options;
  if (!options.since || Number.isNaN(Date.parse(options.since))) throw new Error('--since <time> is required: the time that --start printed');
  for (const flag of ['depth', 'capped']) if (options[flag] && !DEPTHS.includes(options[flag])) throw new Error(`--${flag} must be quick, standard or deep`);
  return options;
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let options;
  try {
    options = parse(process.argv.slice(2));
  } catch (error) {
    console.error(`cost-line: ${error.message}\nUsage: cost-line.mjs --start | --since <time> [--repo <path>] [--depth <d>] [--capped <d>] [--also <role>=<model>]... [<run folder>...]`);
    process.exit(2);
  }
  if (options.start) {
    console.log(new Date().toISOString());
    process.exit(0);
  }
  let root = options.repo ? resolve(options.repo) : null;
  if (!root) {
    try {
      root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      root = process.cwd();
    }
  }
  const runs = options.runs.length ? options.runs.map((run) => resolve(root, run)) : folders(join(root, '.mochi/runs'));
  console.log(costLine(agentsSince({ since: options.since, runs, also: options.also }), options));
}

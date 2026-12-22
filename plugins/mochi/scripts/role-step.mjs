// Creates the step folder of a role and writes its request.json, the first
// step of a call by the role contract (contract/role-contract.md). The
// facts come from the arguments, never from a guess: the coordinator gives
// the head and the base, and the script counts the steps.
//
//   node role-step.mjs <role> --run <id> --head <sha> --base <ref> [--repo <path>] [--model <model>/<effort>] [--stdin]
//
// The folder is <repo>/.mochi/runs/<id>/<nn>-<role>/, with <nn> one more than
// the last step of the run. <repo> is the current folder by default. With
// --stdin, it reads a JSON object with "inputs", "params" and "quoted" from
// standard input, for example from a quoted heredoc. An entry of "quoted"
// gives its "text", or the "file" that holds it: the request gets the file's
// text, so a long one (a ticket) is written once. "guides" of params, the
// paths of extra rules, get their text in the request too: a role always
// reads its request, and can skip a file that it names. It writes
// .mochi/.gitignore with "*" when it is missing, so that no project needs a
// change to keep the runs out of a commit.
//
// It also writes spawn.json, for the coordinator and never for the role:
// when the step was created, and the model and effort that --model gives
// (null without it: a fixed role's roles.json model, or the session's).
// cost-line.mjs counts a flow's agents from it.
//
// Prints the step folder and exits 0. For a role that runs as an agent, a
// second line gives its launch label from persona.mjs, for example
// "label: Ashina no Tengu · finder (sonnet/high)": the coordinator starts
// the Agent's description with it, and never puts it in the prompt. A
// forked role gets none, as a Skill call has no description. The label
// never changes the result: on any persona problem it is the bare role,
// with at most one warning line on standard error. A request that breaks the contract,
// or a .mochi/ that is not the kit's own (state-dirs.mjs), exits 1 with
// each problem and creates nothing. Wrong arguments exit 2.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ROLES, requestProblems } from './role-result-check.mjs';
import { hostileState } from './state-dirs.mjs';

const nextStep = (runDir, role) => {
  const last = existsSync(runDir)
    ? Math.max(0, ...readdirSync(runDir).map((name) => Number(name.match(/^(\d{2})-/)?.[1] ?? 0)))
    : 0;
  return `${String(last + 1).padStart(2, '0')}-${role}`;
};

// The quoted entries with the text of each "file" in its place, and the
// problem of each file that cannot be read.
const readQuoted = (entries) => {
  if (!Array.isArray(entries)) return { quoted: entries, problems: [] };
  const problems = [];
  const quoted = entries.map((entry) => {
    if (typeof entry?.file !== 'string' || 'text' in entry) return entry;
    const { file, ...rest } = entry;
    try {
      return { ...rest, text: readFileSync(file, 'utf8') };
    } catch (error) {
      problems.push(`quoted: ${file} cannot be read (${error.code ?? error.message}).`);
      return entry;
    }
  });
  return { quoted, problems };
};

// params with its guides first, each as { file, text }, and the problem of
// each one that cannot be read.
const readGuides = ({ guides, ...params }) => {
  if (guides === undefined) return { params, problems: [] };
  const problems = [];
  const read = [guides].flat().map((file) => {
    try {
      return { file, text: readFileSync(file, 'utf8') };
    } catch (error) {
      problems.push(`guides: ${file} cannot be read (${error.code ?? error.message}).`);
      return { file };
    }
  });
  return { params: { guides: read, ...params }, problems };
};

const MODEL = /^[a-z]+\/[a-z]+$/;

export const createStep = ({ role, run, head, base, repo, extra = {}, model = null, now = new Date() }, rolesPath = DEFAULT_ROLES) => {
  if (model !== null && !MODEL.test(model)) return { problems: [`--model ${model}: give <model>/<effort>, for example sonnet/high.`] };
  const unknown = Object.keys(extra).filter((key) => !['inputs', 'params', 'quoted'].includes(key));
  if (unknown.length) return { problems: [`standard input: unknown field ${unknown.map((key) => `"${key}"`).join(', ')}; give inputs, params and quoted.`] };
  const roles = JSON.parse(readFileSync(rolesPath, 'utf8'));
  const root = resolve(repo);
  // A .mochi/ that a change brought (tracked, or a link to elsewhere) would
  // take the step folder, and its .gitignore, somewhere else.
  const hostile = hostileState(root, '.mochi');
  if (hostile) return { problems: [`.mochi/ is not the kit's own (${hostile}): no step folder is written.`] };
  const { quoted, problems: unquoted } = readQuoted(extra.quoted ?? []);
  const { params, problems: unguided } = readGuides(extra.params ?? {});
  if (unquoted.length || unguided.length) return { problems: [...unquoted, ...unguided] };
  const runDir = join(root, '.mochi/runs', run ?? '');
  const request = {
    contract: 1,
    role,
    step: nextStep(runDir, role),
    run,
    repo: root,
    base,
    head,
    inputs: { prior: [], ...extra.inputs },
    params,
    quoted,
  };
  const problems = requestProblems(request, roles);
  if (problems.length) return { problems };
  const folder = join(runDir, request.step);
  mkdirSync(folder, { recursive: true });
  const ignore = join(root, '.mochi/.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
  writeFileSync(join(folder, 'request.json'), `${JSON.stringify(request, null, 2)}\n`);
  writeFileSync(join(folder, 'spawn.json'), `${JSON.stringify({ created: now.toISOString(), model }, null, 2)}\n`);
  return { problems: [], folder };
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const at = args.indexOf(flag);
    return at === -1 ? undefined : args[at + 1];
  };
  const role = args[0];
  const [run, head, base] = ['--run', '--head', '--base'].map(value);
  if (!role || role.startsWith('--') || !run || !head || !base) {
    console.error('usage: node role-step.mjs <role> --run <id> --head <sha> --base <ref> [--repo <path>] [--model <model>/<effort>] [--stdin]');
    process.exit(2);
  }
  let extra = {};
  if (args.includes('--stdin')) {
    try {
      extra = JSON.parse(readFileSync(0, 'utf8'));
    } catch (error) {
      console.error(`role-step: standard input is not a JSON object (${error.message}).`);
      process.exit(2);
    }
    if (typeof extra !== 'object' || extra === null || Array.isArray(extra)) {
      console.error('role-step: standard input is not a JSON object.');
      process.exit(2);
    }
  }
  const { problems, folder } = createStep({ role, run, head, base, repo: value('--repo') ?? process.cwd(), extra, model: value('--model') ?? null });
  if (problems.length) {
    for (const problem of problems) console.error(`role-step: ${problem}`);
    process.exit(1);
  }
  console.log(folder);
  const model = value('--model') ?? null;
  try {
    if (JSON.parse(readFileSync(DEFAULT_ROLES, 'utf8')).roles[role]['runs-as'].agent) {
      let label = `${role}${model ? ` (${model})` : ''}`;
      try {
        label = (await import('./persona.mjs')).personas().label(role, { model });
      } catch (error) {
        console.error(`role-step: no persona name (${error.message}).`);
      }
      console.log(`label: ${label}`);
    }
  } catch {
    // The request is written and checked: a label is only for display.
  }
}

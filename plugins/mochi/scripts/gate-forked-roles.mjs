// PreToolUse on Skill: a forked role skill (roles.json `runs-as.context:
// fork`: the committer, the PR writer, the tidier, the stacker) runs only on
// a request that one of its coordinators wrote. The call is let through when the role has an
// open step folder in .mochi/runs/<run>/<nn>-<role>/: its request.json names
// the role, it has no result.json, and its spawn.json was created in the
// last hour. Otherwise it exits 2, and the reason names the coordinators:
// the role's `coordinators` in roles.json, which kit-rules checks against
// the skills whose SKILL.md runs `role-step.mjs <role>`.
//
// It stops a call with no request. A session that writes the request itself
// and then calls the role passes, as the coordinator does. A skill name is
// matched bare or with the `mochi:` prefix, so a project skill with the bare
// name of a forked role is gated too; another plugin's prefix passes.
// Cardinal's step folders, outside .mochi/runs/, are not read.
//
// It fails open: any error lets the call through, with the reason on stderr.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
export const WINDOW_MS = 60 * 60 * 1000;

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

// The forked roles of roles.json: [{ role, skill, coordinators }].
export const forkedRoles = (root = ROOT) =>
  Object.entries(readJson(join(root, 'roles.json')).roles)
    .filter(([, entry]) => entry['runs-as']?.context === 'fork')
    .map(([role, entry]) => ({ role, skill: entry['runs-as'].skill, coordinators: entry.coordinators ?? [] }));

// The skills whose SKILL.md runs `role-step.mjs <role>`: its coordinators.
export const coordinatorsOf = (role, root = ROOT) => {
  const skills = join(root, 'skills');
  const runs = new RegExp(`role-step\\.mjs ${role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
  return readdirSync(skills)
    .filter((name) => existsSync(join(skills, name, 'SKILL.md')) && runs.test(readFileSync(join(skills, name, 'SKILL.md'), 'utf8')))
    .sort();
};

// An open step folder of the role, created within the window, or null.
export const openRequest = (repo, role, now = Date.now()) => {
  const runs = join(repo, '.mochi/runs');
  if (!existsSync(runs)) return null;
  const step = new RegExp(`^\\d{2}-${role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  for (const run of readdirSync(runs, { withFileTypes: true }).filter((entry) => entry.isDirectory()))
    for (const name of readdirSync(join(runs, run.name)).filter((entry) => step.test(entry))) {
      const folder = join(runs, run.name, name);
      if (!existsSync(join(folder, 'request.json')) || existsSync(join(folder, 'result.json'))) continue;
      let request;
      let spawn;
      try {
        request = readJson(join(folder, 'request.json'));
        spawn = readJson(join(folder, 'spawn.json'));
      } catch {
        continue;
      }
      const created = Date.parse(spawn?.created);
      if (request?.role === role && created <= now && now - created <= WINDOW_MS) return folder;
    }
  return null;
};

// "the `commit` skill", or "the `build`, `pr` or `review` skill".
const skills = (names) => {
  const quoted = names.map((name) => `\`${name}\``);
  return `the ${quoted.length > 1 ? `${quoted.slice(0, -1).join(', ')} or ${quoted.at(-1)}` : quoted[0]} skill`;
};

export const reasonFor = (role, coordinators) => {
  const names = skills([].concat(coordinators));
  return `mochi: the ${role} runs only on a request that ${names} writes, and no request of the ${role} is open in .mochi/runs/. Run ${names} instead: it writes the request and calls the ${role}.`;
};

// The reason this call is blocked, or null.
export const decide = (input, { root = ROOT, now = Date.now(), repoOf = (cwd) => execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } = {}) => {
  if (input?.tool_name !== 'Skill') return null;
  const name = String(input.tool_input?.skill ?? '');
  const bare = name.startsWith('mochi:') ? name.slice('mochi:'.length) : name.includes(':') ? null : name;
  if (!bare) return null;
  const forked = forkedRoles(root).find(({ skill }) => skill === bare);
  if (!forked) return null;
  if (openRequest(repoOf(input.cwd ?? process.cwd()), forked.role, now)) return null;
  const coordinators = forked.coordinators.length ? forked.coordinators : coordinatorsOf(forked.role, root);
  return reasonFor(forked.role, coordinators.length ? coordinators : ['its coordinator']);
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let reason = null;
  try {
    reason = decide(JSON.parse(readFileSync(0, 'utf8')));
  } catch (error) {
    process.stderr.write(`mochi: the forked-role gate could not check this call (${error.message}); it goes through.\n`);
    process.exit(0);
  }
  if (reason) {
    process.stderr.write(reason);
    process.exit(2);
  }
  process.exit(0);
}

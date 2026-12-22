// Checks the kit's own rules from CLAUDE.md and CONTRIBUTING.md that have
// an exact answer, so a contributor gets a failing test instead of a review
// note. Each check takes the repository root and returns its problems, one
// line each, with the path to fix.
//
//   node scripts/kit-rules.mjs [repository root]
//     Prints each problem and exits 1, or exits 0 when there is none.
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coordinatorsOf } from '../plugins/mochi/scripts/gate-forked-roles.mjs';
import { validate } from '../plugins/mochi/scripts/json-schema.mjs';

const PLUGINS = ['mochi', 'mochi-react', 'mochi-python'];
// A plugin's agent or skill by name, for example mochi:bar-raiser or
// /mochi:review. A name is a role ID or a skill's folder.
const PLUGIN_REF = String.raw`\b(mochi(?:-react|-python)?):([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\b`;
// CONTRIBUTING's Tags section: the subject tags of each suite, then the
// tags that any case can have.
const SUBJECT_TAGS = {
  mochi: 'plan build builder split fix-bug commit pr setup dependencies review refactor tidy correctness tests hygiene data a11y security',
  'mochi-react': 'architecture components forms i18n performance state testing conventions a11y',
  'mochi-python': 'architecture domain service-layer api-design openapi persistence testing conventions api-contract',
};
const SHARED_TAGS = ['core', 'smoke'];
// CONTRIBUTING gives the smoke tag to one case in these suites.
const ONE_SMOKE = ['mochi', 'mochi-python'];
// The case folders of each plugin: the eval suite, and the benchmarks that
// stay out of it (CONTRIBUTING's Benchmarks part). A benchmark links the
// eval suite's git-worked grader.
const SUITES = [
  { dir: 'evals', gitWorked: '../../_shared/git-worked.md' },
  { dir: 'benchmarks', gitWorked: '../../../evals/_shared/git-worked.md' },
];
// Folders whose Markdown is case material, not docs that readers copy from.
const CASE_FOLDERS = SUITES.map((suite) => `/${suite.dir}/`);
const inCaseFolder = (path) => CASE_FOLDERS.some((folder) => path.includes(folder));
const VERSION_FIX = 'write 1.x.y, or v1.x.y for a tag';

const read = (root, path) => readFileSync(join(root, path), 'utf8');
const list = (root, dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).sort() : []);

// The top-level `key: value` lines between the first two `---` lines.
const frontmatterOf = (text) => {
  const block = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/)?.[1];
  if (block === undefined) return undefined;
  return Object.fromEntries([...block.matchAll(/^([\w-]+):[ \t]*(.*)$/gm)].map(([, key, value]) => [key, value.trim()]));
};

const skillFiles = (root) =>
  PLUGINS.flatMap((plugin) =>
    list(root, `plugins/${plugin}/skills`)
      .map((name) => `plugins/${plugin}/skills/${name}/SKILL.md`)
      .filter((path) => existsSync(join(root, path))),
  );
const agentFiles = (root) =>
  PLUGINS.flatMap((plugin) =>
    list(root, `plugins/${plugin}/agents`)
      .filter((name) => name.endsWith('.md'))
      .map((name) => `plugins/${plugin}/agents/${name}`),
  );
const graderFiles = (root) =>
  PLUGINS.flatMap((plugin) =>
    SUITES.flatMap(({ dir }) =>
      list(root, `plugins/${plugin}/${dir}`).flatMap((name) =>
        list(root, `plugins/${plugin}/${dir}/${name}/graders`)
          .filter((file) => file.endsWith('.md'))
          .map((file) => `plugins/${plugin}/${dir}/${name}/graders/${file}`),
      ),
    ),
  );
// Every Markdown file of a plugin, eval cases included.
const markdownFiles = (root, dir) =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'results' ? [] : markdownFiles(root, path);
    return entry.isFile() && entry.name.endsWith('.md') ? [path] : [];
  });

const caseDirs = (root, plugin, dir = 'evals') =>
  list(root, `plugins/${plugin}/${dir}`).filter(
    (name) => !name.startsWith('_') && name !== 'results' && lstatSync(join(root, `plugins/${plugin}/${dir}/${name}`)).isDirectory(),
  );

// The Markdown that readers copy from: the root files, docs/, extras/ and
// the plugins, without the eval and benchmark cases and the changelog.
const docFiles = (root) => [
  ...list(root, '.').filter((name) => name.endsWith('.md') && name !== 'CHANGELOG.md'),
  ...['docs', 'extras', ...PLUGINS.map((plugin) => `plugins/${plugin}`)]
    .filter((dir) => existsSync(join(root, dir)))
    .flatMap((dir) => markdownFiles(root, dir))
    .filter((path) => !inCaseFolder(path)),
];

const agentNames = (root) =>
  new Map(PLUGINS.map((plugin) => [plugin, new Set(agentFiles(root).filter((path) => path.startsWith(`plugins/${plugin}/`)).map((path) => frontmatterOf(read(root, path))?.name))]));

export const checks = {
  manifests(root) {
    const parse = (path) => {
      try {
        return [JSON.parse(read(root, path)), []];
      } catch (error) {
        return [undefined, [`${path}: not valid JSON (${error.message}).`]];
      }
    };
    const [marketplace, problems] = parse('.claude-plugin/marketplace.json');
    if (!marketplace) return problems;
    const versions = new Map();
    for (const entry of marketplace.plugins ?? []) {
      const path = `${entry.source.replace(/^\.\//, '')}/.claude-plugin/plugin.json`;
      const [manifest, errors] = parse(path);
      problems.push(...errors);
      if (!manifest) continue;
      if (manifest.name !== entry.name) problems.push(`${path}: name ${manifest.name}, but the marketplace calls it ${entry.name}.`);
      versions.set(path, manifest.version);
    }
    const counts = [...versions.values()].reduce((map, version) => map.set(version, (map.get(version) ?? 0) + 1), new Map());
    const usual = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    for (const [path, version] of versions)
      if (version !== usual) problems.push(`${path}: version ${version}, but the other plugins have ${usual}. A release sets one version.`);
    return problems;
  },

  frontmatter(root) {
    const problems = [];
    for (const path of [...skillFiles(root), ...agentFiles(root)]) {
      const fields = frontmatterOf(read(root, path));
      if (!fields) {
        problems.push(`${path}: no frontmatter.`);
        continue;
      }
      for (const key of ['name', 'description']) if (!fields[key]) problems.push(`${path}: no ${key} in the frontmatter.`);
      const folder = path.match(/skills\/([^/]+)\/SKILL\.md$/)?.[1];
      if (folder && fields.name && fields.name !== folder) problems.push(`${path}: name is ${fields.name}, not its folder ${folder}.`);
      const file = path.match(/agents\/([^/]+)\.md$/)?.[1];
      if (file && fields.name && fields.name !== file) problems.push(`${path}: name is ${fields.name}, not its file name ${file}.`);
    }
    return problems.sort();
  },

  agentRefs(root) {
    const agents = agentNames(root);
    const skills = new Map(PLUGINS.map((plugin) => [plugin, new Set(list(root, `plugins/${plugin}/skills`))]));
    const problems = [];
    for (const plugin of PLUGINS)
      for (const path of markdownFiles(root, `plugins/${plugin}`))
        for (const [ref, owner, id] of read(root, path).matchAll(new RegExp(PLUGIN_REF, 'g')))
          if (!agents.get(owner)?.has(id) && !skills.get(owner)?.has(id)) problems.push(`${path}: ${ref} is no agent or skill of ${owner}.`);
    // A grader that checks which agent ran names it with its plugin.
    for (const path of graderFiles(root)) {
      const text = read(root, path);
      if (!/^tool: Agent$/m.test(text)) continue;
      const match = text.match(/^input_match: (.*)$/m)?.[1] ?? '';
      for (const [ref, owner, id] of match.matchAll(new RegExp(PLUGIN_REF, 'g')))
        if (!agents.get(owner)?.has(id)) problems.push(`${path}: ${ref} is no agent of ${owner}.`);
    }
    return [...new Set(problems)].sort();
  },

  evalLayout(root) {
    const problems = [];
    for (const plugin of PLUGINS) {
      const allowed = new Set([...SUBJECT_TAGS[plugin].split(' '), ...SHARED_TAGS]);
      const subjects = new Set(SUBJECT_TAGS[plugin].split(' '));
      let smoke = 0;
      for (const suite of SUITES)
        for (const name of caseDirs(root, plugin, suite.dir)) {
          const dir = `plugins/${plugin}/${suite.dir}/${name}`;
          for (const file of ['prompt.md', 'fixture.sh', 'case.yaml'])
            if (!existsSync(join(root, dir, file))) problems.push(`${dir}: no ${file}.`);
          if (existsSync(join(root, dir, 'case.yaml'))) {
            const caseName = read(root, `${dir}/case.yaml`).match(/^name: *(.*)$/m)?.[1]?.trim();
            if (caseName !== name) problems.push(`${dir}/case.yaml: name is ${caseName ?? 'not set'}, not its folder.`);
          }
          const link = `${dir}/graders/git-worked.md`;
          const isLink = existsSync(join(root, link)) && lstatSync(join(root, link)).isSymbolicLink();
          if (!isLink || readlinkSync(join(root, link)) !== suite.gitWorked) problems.push(`${link}: not a link to ${suite.gitWorked}.`);
          if (!existsSync(join(root, dir, 'prompt.md'))) continue;
          const tags = (read(root, `${dir}/prompt.md`).match(/^tags: *\[(.*)\]$/m)?.[1] ?? '').split(',').map((tag) => tag.trim()).filter(Boolean);
          for (const tag of tags) if (!allowed.has(tag)) problems.push(`${dir}/prompt.md: tag ${tag} is not in CONTRIBUTING's list for ${plugin}.`);
          if (!tags.some((tag) => subjects.has(tag))) problems.push(`${dir}/prompt.md: no subject tag from CONTRIBUTING's list for ${plugin}.`);
          if (suite.dir === 'evals' && tags.includes('smoke')) smoke += 1;
          // The eval runner refuses a plugin inside the eval directory that is
          // not inside the case's own directory.
          const entries = read(root, `${dir}/prompt.md`).match(/^plugins: *\[(.*)\]$/m)?.[1] ?? '';
          for (const entry of [...entries.matchAll(/"([^"]*)"/g)].map(([, path]) => path)) {
            const path = posix.normalize(posix.join(dir, entry));
            if (!existsSync(join(root, path))) problems.push(`${dir}/prompt.md: plugin ${entry} does not exist.`);
            else if (path.startsWith(`plugins/${plugin}/${suite.dir}/`) && !path.startsWith(`${dir}/`))
              problems.push(`${dir}/prompt.md: plugin ${entry} is in ${suite.dir}/ but not in this case; the eval runner refuses it.`);
          }
        }
      if (ONE_SMOKE.includes(plugin) && smoke !== 1)
        problems.push(`plugins/${plugin}/evals: ${smoke} cases have the smoke tag; CONTRIBUTING gives it to one.`);
    }
    return problems.sort();
  },

  // CLAUDE.md: a version in a docs example is 1.x.y, and its tag v1.x.y. An
  // example is a code block or a code span; a version in plain text says
  // where a figure came from, and stays.
  docVersions(root) {
    const problems = [];
    for (const path of docFiles(root)) {
      // The marker that opened the code block, until a line closes it.
      let fence;
      read(root, path)
        .split('\n')
        .forEach((line, index) => {
          const marker = line.match(/^\s*(```+|~~~+)/)?.[1];
          if (marker && (!fence || marker.startsWith(fence))) {
            fence = fence ? undefined : marker;
            return;
          }
          const code = fence ? [line] : [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
          for (const text of code)
            for (const [version] of text.matchAll(/\bv?\d+\.\d+\.\d+\b/g))
              problems.push(`${path}:${index + 1}: ${version} in an example; ${VERSION_FIX}.`);
        });
    }
    return problems;
  },

  // CLAUDE.md: a short intro, `### Update` only when users must do a step,
  // one `### <name> plugin` for each changed plugin, then `### For
  // contributors`. Each item starts with a bold lead.
  changelog(root) {
    if (!existsSync(join(root, 'CHANGELOG.md'))) return ['CHANGELOG.md: missing.'];
    const problems = [];
    const rank = (title) => (title === 'Update' ? 0 : PLUGINS.some((plugin) => title === `${plugin} plugin`) ? 1 : title === 'For contributors' ? 2 : -1);
    let release;
    let seen;
    let highest;
    for (const line of read(root, 'CHANGELOG.md').split('\n')) {
      const heading = line.match(/^## (.*)$/);
      if (heading) {
        release = heading[1].match(/^(\d+\.\d+\.\d+) — (?:\d{4}-\d{2}-\d{2}|unreleased)$/)?.[1] ?? heading[1];
        if (release === heading[1]) problems.push(`CHANGELOG.md: "${line}" is not "## X.Y.Z — YYYY-MM-DD" or "— unreleased".`);
        seen = new Set();
        highest = -1;
        continue;
      }
      if (release === undefined) continue;
      const section = line.match(/^### (.*)$/)?.[1];
      if (section !== undefined) {
        const order = rank(section);
        if (order < 0) problems.push(`CHANGELOG.md: in ${release}, "${line}" is not Update, a "<plugin> plugin" or For contributors.`);
        else if (seen.has(section)) problems.push(`CHANGELOG.md: in ${release}, "${line}" appears twice.`);
        else if (order < highest)
          problems.push(
            highest === 2
              ? `CHANGELOG.md: in ${release}, "${line}" comes after For contributors, which is last.`
              : `CHANGELOG.md: in ${release}, "${line}" comes after a plugin section; Update is first.`,
          );
        seen.add(section);
        highest = Math.max(highest, order);
        continue;
      }
      if (/^(- |\d+\. )/.test(line) && !/^(- |\d+\. )\*\*/.test(line))
        problems.push(`CHANGELOG.md: in ${release}, the item "${line}" has no bold lead.`);
    }
    return problems.sort();
  },

  // CONTRIBUTING: a stack skill names each preset of its plugin as
  // `${CLAUDE_PLUGIN_ROOT}/presets/<file>`, which is how setup-project finds it.
  presets(root) {
    const problems = [];
    for (const plugin of PLUGINS) {
      const skills = skillFiles(root).filter((path) => path.startsWith(`plugins/${plugin}/`));
      const named = new Set();
      for (const skill of skills)
        for (const [, file] of read(root, skill).matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/presets\/([\w.-]+)/g)) {
          named.add(file);
          if (!existsSync(join(root, `plugins/${plugin}/presets/${file}`))) problems.push(`${skill}: names presets/${file}, which does not exist.`);
        }
      for (const file of list(root, `plugins/${plugin}/presets`).filter((name) => !name.startsWith('.')))
        if (!named.has(file)) problems.push(`plugins/${plugin}/presets/${file}: no skill of ${plugin} names it.`);
    }
    return problems.sort();
  },

  // CLAUDE.md: a role's model and effort live in its plugin's roles.json, and
  // the frontmatter of its skill or agent matches it. A fixed role runs on its
  // own model; a routed one inherits the session's, which a coordinator may
  // change.
  roles(root) {
    const problems = [];
    const schema = JSON.parse(read(root, 'plugins/mochi/contract/roles.schema.json'));
    for (const plugin of PLUGINS) {
      const path = `plugins/${plugin}/roles.json`;
      if (!existsSync(join(root, path))) continue;
      let manifest;
      try {
        manifest = JSON.parse(read(root, path));
      } catch (error) {
        problems.push(`${path}: not valid JSON (${error.message}).`);
        continue;
      }
      const invalid = validate(manifest, schema);
      if (invalid.length) {
        problems.push(...invalid.map((problem) => `${path} ${problem}`));
        continue;
      }
      const cases = caseDirs(root, plugin);
      for (const [id, role] of Object.entries(manifest.roles)) {
        const at = `${path} ${id}`;
        const { agent, skill, context } = role['runs-as'];
        if (Boolean(agent) === Boolean(skill)) problems.push(`${at}: runs-as names exactly one of agent and skill.`);
        if (skill && context !== 'fork') problems.push(`${at}: a skill role runs with context fork, or its model does not apply.`);
        if (role.kind === 'fixed' && role.ladder) problems.push(`${at}: a fixed role has a fallback, not a ladder.`);
        if (role.kind === 'routed' && role.fallback) problems.push(`${at}: a routed role has a ladder, not a fallback.`);
        const file = skill
          ? `plugins/${plugin}/skills/${skill}/SKILL.md`
          : agentFiles(root).find((candidate) => candidate.startsWith(`plugins/${plugin}/`) && frontmatterOf(read(root, candidate))?.name === agent);
        if (!file || !existsSync(join(root, file))) {
          problems.push(`${at}: no ${skill ? `skill ${skill}` : `agent ${agent}`} in ${plugin}.`);
          continue;
        }
        const fields = frontmatterOf(read(root, file)) ?? {};
        const model = role.kind === 'fixed' ? role.model : 'inherit';
        if (fields.model !== model) problems.push(`${file}: model is ${fields.model ?? 'not set'}; roles.json gives ${model} for the ${id}.`);
        if (role.kind === 'fixed' && fields.effort !== role.effort) problems.push(`${file}: effort is ${fields.effort ?? 'not set'}; roles.json gives ${role.effort} for the ${id}.`);
        if (role.kind === 'routed' && fields.effort !== undefined) problems.push(`${file}: effort is ${fields.effort}; a routed role takes the effort of its caller, so it sets none.`);
        if (skill && fields.context !== 'fork') problems.push(`${file}: context is ${fields.context ?? 'not set'}; the ${id} runs forked.`);
        // A forked role lists its coordinators, exactly the skills that run
        // role-step.mjs for it: the gate names them, and no other skill can
        // become a caller unseen.
        if (skill) {
          const found = coordinatorsOf(id, join(root, 'plugins', plugin));
          const listed = [...(role.coordinators ?? [])].sort();
          if (!listed.length) problems.push(`${at}: a forked role lists its coordinators.`);
          else if (found.join() !== listed.join())
            problems.push(`${at}: coordinators lists ${listed.join(', ')}, but ${found.length ? `${found.join(', ')} run` : 'no skill runs'} role-step.mjs ${id}.`);
        } else if (role.coordinators) problems.push(`${at}: only a forked role lists coordinators.`);
        for (const pattern of role.evals) {
          const match = new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
          if (!cases.some((name) => match.test(name))) problems.push(`${at}: no eval case of ${plugin} matches ${pattern}.`);
        }
      }
    }
    return problems.sort();
  },

  // The persona packs: display names only, so each must name roles that
  // exist (or are reserved for a later plugin), and the default pack, the
  // face of the kit, names every role and agent of mochi.
  personas(root) {
    const dir = 'plugins/mochi/personas';
    const problems = [];
    const json = (path) => {
      try {
        return JSON.parse(read(root, path));
      } catch (error) {
        problems.push(`${path}: not valid JSON (${error.message}).`);
        return undefined;
      }
    };
    const schema = json(`${dir}/pack.schema.json`);
    const roles = Object.keys(json('plugins/mochi/roles.json')?.roles ?? {});
    const agents = [...(agentNames(root).get('mochi') ?? [])];
    const reserved = json(`${dir}/reserved-roles.json`)?.roles ?? [];
    if (!schema) return problems;
    const known = new Set([...roles, ...agents, ...reserved]);
    const packs = list(root, dir).filter((name) => name.endsWith('.json') && !['pack.schema.json', 'reserved-roles.json'].includes(name));
    for (const file of packs) {
      const path = `${dir}/${file}`;
      const pack = json(path);
      if (!pack) continue;
      if (pack.format !== 1) {
        problems.push(`${path}: format is ${JSON.stringify(pack.format)}; a pack has format 1.`);
        continue;
      }
      const invalid = validate(pack, schema);
      if (invalid.length) {
        problems.push(...invalid.map((problem) => `${path} ${problem}`));
        continue;
      }
      if (`${pack.id}.json` !== file) problems.push(`${path}: id is ${pack.id}, not its file name.`);
      for (const role of Object.keys(pack.roles)) if (!known.has(role)) problems.push(`${path}: ${role} is no role of roles.json, no agent and not in reserved-roles.json.`);
      if (pack.id === 'sekiro')
        for (const role of [...new Set([...roles, ...agents])]) if (!pack.roles[role]) problems.push(`${path}: the default pack has no name for ${role}.`);
    }
    if (!packs.includes('sekiro.json')) problems.push(`${dir}: no sekiro.json, the default pack.`);
    return problems.sort();
  },

  // The read-only hook (guard-roles.mjs) holds every agent of a kit plugin
  // that its roles.json does not name to read-only, so such an agent lists
  // its tools, and none of them writes: a write agent must be a role.
  readOnlyAgents(root) {
    const problems = [];
    for (const plugin of PLUGINS) {
      const path = `plugins/${plugin}/roles.json`;
      let roles = {};
      try {
        roles = existsSync(join(root, path)) ? JSON.parse(read(root, path)).roles : {};
      } catch {
        continue; // the roles check names it
      }
      const roleAgents = new Set(Object.values(roles).map((role) => role['runs-as']?.agent).filter(Boolean));
      for (const file of agentFiles(root).filter((candidate) => candidate.startsWith(`plugins/${plugin}/`))) {
        const fields = frontmatterOf(read(root, file)) ?? {};
        if (roleAgents.has(fields.name)) continue;
        if (!fields.tools) {
          problems.push(`${file}: no tools line, so it gets every tool; an agent that is not a role is read-only and lists its tools.`);
          continue;
        }
        const writes = fields.tools.split(/[,\s]+/).filter((tool) => ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool));
        if (writes.length) problems.push(`${file}: has ${writes.join(', ')}, but an agent that is not a role is read-only; make it a role in roles.json.`);
      }
    }
    return problems.sort();
  },

  // A plugin file that names `${CLAUDE_PLUGIN_ROOT}/<path>` reads it at run
  // time, so a stale or mistyped path fails only in a session. The root is
  // the nearest folder with a plugin manifest, which also covers the eval
  // stubs, and at most the plugin's own folder.
  pluginPaths(root) {
    const pluginRoot = (path, top) => {
      let dir = posix.dirname(path);
      while (dir !== top && !existsSync(join(root, dir, '.claude-plugin/plugin.json'))) dir = posix.dirname(dir);
      return dir;
    };
    return PLUGINS.flatMap((plugin) => markdownFiles(root, `plugins/${plugin}`).map((path) => [path, `plugins/${plugin}`]))
      .filter(([path]) => !inCaseFolder(path))
      .flatMap(([path, top]) =>
        [...read(root, path).matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/g)]
          .map(([, target]) => target)
          .filter((target) => !existsSync(join(root, pluginRoot(path, top), target)))
          .map((target) => `${path}: names \${CLAUDE_PLUGIN_ROOT}/${target}, which does not exist.`),
      )
      .sort();
  },

  // Claude Code fills `${user_config.<key>}` into a skill's or an agent's
  // text from the plugin's options. A key that the manifest does not declare
  // stays as it is written, and outside single quotes the shell then fails
  // on it, so each one is declared and quoted: the script maps it to the
  // default.
  userConfig(root) {
    return PLUGINS.flatMap((plugin) => {
      const manifest = `plugins/${plugin}/.claude-plugin/plugin.json`;
      let declared = new Set();
      try {
        declared = new Set(Object.keys(JSON.parse(read(root, manifest)).userConfig ?? {}));
      } catch {
        return [];
      }
      return [...skillFiles(root), ...agentFiles(root)]
        .filter((path) => path.startsWith(`plugins/${plugin}/`))
        .flatMap((path) =>
          read(root, path)
            .split('\n')
            .flatMap((line, index) =>
              [...line.matchAll(/(.)?\$\{user_config\.([A-Za-z0-9_]+)\}(.)?/g)].flatMap(([, before, key, after]) => [
                ...(declared.has(key) ? [] : [`${path}:${index + 1}: \${user_config.${key}} is no option of ${manifest}.`]),
                ...(before === "'" && after === "'" ? [] : [`${path}:${index + 1}: put \${user_config.${key}} in single quotes, so that a value that is not filled in reaches the script as text.`]),
              ]),
            ),
        );
    }).sort();
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? '.';
  const problems = Object.values(checks).flatMap((check) => check(root));
  for (const problem of problems) console.error(problem);
  process.exit(problems.length ? 1 : 0);
}

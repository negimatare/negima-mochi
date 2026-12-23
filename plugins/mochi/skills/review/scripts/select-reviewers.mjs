// Decides how deep to review a change, its areas, the checklist items of
// each area and the review roles. The depth, each skipped file, each trust
// boundary and each security reviewer come with their reason. Facts and
// rules come from git and files; the judgement stays with the roles.
//
//   node select-reviewers.mjs --base <ref> [--head <sha>]
//        [--depth auto|quick|standard|deep] [--risk low|medium|high]
//        [--surfaces ui,security,...] [--full] [--repo <path>]
//        [--ceiling quick|standard|deep] [--models cheap|balanced|thorough]
//        [--agents <n>] [--spec]
//
// --ceiling, --models and --agents are the user's settings (the plugin
// options review_depth, review_models and review_agents), and take the
// cheap default when missing or not valid (review-settings.mjs). The depth
// is the auto depth capped at the ceiling, then raised to cardinal.json's;
// a --depth or a --full from the user's request is not capped. The models
// of the presets and roles.json go through the tier. The round's agents
// (each area's finders and its security reviewer) are counted, and the
// smallest mergeable areas merge while they are above the budget minus one
// Important finding's voters. Then each whole area under
// review-presets.json small-area.lines changed lines merges into a
// small-change area (at most small-area.group lines and 12 important items),
// with the union of its parts' own items and boundaries, when the change
// also has a larger area.
//
// --spec: the change has a spec, so the round also starts one finder that
// checks the whole change against it. Its model and effort (the preset's
// "spec") come as "spec", and it counts as one of the round's agents.
//
// An item also matches by trigger.removed, regexes on the removed lines.
// An area over 12 important finder items is split by its files; one file
// is split by its important items instead, into ceil(n/12) groups, and only
// the first group gets the nit items and the security reviewer. Nit items
// never cause a split.
//
// --audit <path>... is refactor's audit of an area as it stands: the
// tracked files under the paths take the place of the change, and every line
// of them counts as added. Only the items for "audit" match. The depth is
// standard, the rules come from HEAD, and the area stays whole: its
// important items go to ceil(n/12) groups, never split by files.
//
// The change is <base>...<head>. Without --head, it is the working tree
// against the merge base of <base> and HEAD, plus the untracked files that
// git does not ignore: what a review of the current branch reviews.
//
// The rules come from the base, never from the change: REVIEW.md (its
// "Sensitive paths" and "Skip" bullets) and cardinal.json (its "depth", the
// lowest depth of the repository), by `git show <base>:<path>`.
//
// Checklist items come from the mochi plugin's checklist/items.json and from
// the "checklist" file of each stack registry entry (registry.mjs). An item with
// a "stack" trigger matches where the "stack" module of the plugin that
// ships it says so: appliesTo(dir, requires), with the item's
// "trigger.requires" packages (none by default). A trigger with only
// "stack" matches on the stack alone.
//
// Prints one JSON object: depth, reason, lines, areas (name, files, lines,
// boundary, items, security, roles), voters, skipped, rules-from, review-md
// (whether the base has a REVIEW.md). The registry lives outside the
// working tree, and its folder must be the user's own, as its entries name
// code to import. Exit 1 with
// a message when git fails or a rule file does not parse; 2 on wrong
// arguments.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { addedLines, removedLines } from './diff-lines.mjs';
import { inside } from '../../../scripts/real-path.mjs';
import { readRegistry } from '../../../scripts/registry.mjs';
import { deeper, mapSpec, modelOf, readSetting } from './review-settings.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PRESETS_FILE = join(HERE, 'review-presets.json');
const ROLES_FILE = resolve(HERE, '../../../roles.json');
const CORE_ITEMS = resolve(HERE, '../../../checklist/items.json');
const DEPTHS = ['quick', 'standard', 'deep'];
const SMALL = 80;
const ITEM_CAP = 12;

const USAGE =
  'Usage: select-reviewers.mjs (--base <ref> [--head <sha>] | --audit <path>...) [--depth auto|quick|standard|deep] [--risk low|medium|high] [--surfaces a,b] [--full] [--repo <path>] [--ceiling quick|standard|deep] [--models cheap|balanced|thorough] [--agents <n>] [--spec]';

const globToRegExp = (glob) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\//g, '\u0000')
      .replace(/\*\*/g, '\u0001')
      .replace(/\*/g, '[^/]*')
      .replace(/\?/g, '[^/]')
      .replace(/\u0000/g, '(?:.*/)?')
      .replace(/\u0001/g, '.*')}$`,
  );

// A path rule of REVIEW.md: a glob, a folder ("server/billing/") or a file.
const pathRule = (rule) => {
  const clean = rule.replace(/^\.\//, '');
  if (/[*?]/.test(clean)) return globToRegExp(clean);
  const folder = clean.replace(/\/$/, '');
  return { test: (path) => path === folder || path.startsWith(`${folder}/`) };
};

// The bullets under each "## " heading of a Markdown file, by heading.
const sections = (text) => {
  const found = {};
  let heading = null;
  for (const line of text.split('\n')) {
    const title = line.match(/^##\s+(.+?)\s*$/);
    if (title) {
      heading = title[1].toLowerCase();
      found[heading] = [];
    } else if (heading) {
      const bullet = line.match(/^\s*[-*]\s+(.+?)\s*$/);
      if (bullet) found[heading].push(bullet[1]);
    }
  }
  return found;
};
const bulletsUnder = (found, prefix) =>
  Object.entries(found)
    .filter(([heading]) => heading.startsWith(prefix))
    .flatMap(([, bullets]) => bullets)
    .map((bullet) => bullet.match(/`([^`]+)`/)?.[1] ?? bullet.split(/\s+/)[0])
    .filter(Boolean);

const LOCKFILES = new Set([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb',
  'poetry.lock', 'uv.lock', 'Pipfile.lock', 'pdm.lock', 'Cargo.lock', 'go.sum', 'composer.lock',
  'Gemfile.lock', 'packages.lock.json',
]);
const GENERATED = [/\.min\.(js|css)$/, /\.map$/];
const WORKING_STATE = /^\.(reviews|plans|mochi)\//;

const LANGUAGES = {
  py: 'Python', ts: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript', tsx: 'React', jsx: 'React',
  js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', sql: 'SQL', md: 'Docs', mdx: 'Docs',
  rst: 'Docs', txt: 'Docs', css: 'CSS', scss: 'CSS', less: 'CSS', html: 'HTML', htm: 'HTML',
  vue: 'Vue', svelte: 'Svelte', yml: 'Config', yaml: 'Config', json: 'Config', toml: 'Config',
  ini: 'Config', cfg: 'Config', sh: 'Shell', bash: 'Shell', zsh: 'Shell', go: 'Go', rb: 'Ruby',
  java: 'Java', kt: 'Kotlin', rs: 'Rust', cs: 'C#', php: 'PHP', swift: 'Swift',
};
const UI = new Set(['React', 'HTML', 'CSS', 'Vue', 'Svelte']);
const language = (path) => {
  const base = path.split('/').pop();
  if (/^Dockerfile/.test(base)) return 'Docker';
  return LANGUAGES[extname(base).slice(1).toLowerCase()] ?? 'Other';
};
const folderOf = (path) => (path.includes('/') ? `${path.split('/')[0]}/` : './');
const areaName = (path) => `${language(path)} — ${folderOf(path)}`;
// Areas that may merge under the agent budget: the same language, or the JS
// family, which shares its reviewers.
const JS_FAMILY = new Set(['React', 'TypeScript', 'JavaScript']);
const family = (label) => (JS_FAMILY.has(label) ? 'JS' : label);
// A merged area's name: its labels, then its folders, each sorted.
const mergedName = (labels, folders) => `${[...labels].sort().join(' + ')} — ${[...folders].sort().join(' + ')}`;

// Trust boundaries: a path pattern, or a pattern on an added or a removed
// line (removing an auth check reaches the boundary too). Each kind errs
// toward a boundary; the Skip globs of REVIEW.md and --depth override it.
const BOUNDARIES = [
  {
    kind: 'database access',
    paths: ['**/migrations/**', '**/*.sql', '**/models/**', '**/models.py', '**/db/**', '**/repositories/**', '**/alembic/**', '**/schema.prisma'],
    lines: [
      /\b(SELECT|INSERT\s+INTO|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE)\b/,
      /\bUPDATE\s+\w+\s+SET\b/,
      /\.(query|execute|executemany|raw)\(/,
      /\.objects\.(filter|get|create|update|delete|all|exclude)\(/,
      /\.(findMany|findUnique|findFirst|createMany|updateMany|deleteMany|upsert)\(/,
      /\.(where|find_by|pluck|joins)\(/,
      /\bActiveRecord::/,
      /\bknex\(/,
    ],
  },
  {
    kind: 'auth or permissions',
    paths: [
      '**/auth/**', '**/auth.*', '**/permissions/**', '**/permissions.*', '**/middleware/**', '**/middleware.*', '**/security/**',
      '**/access/**', '**/access.*', '**/policies/**', '**/policy.*', '**/roles.*',
    ],
    lines: [/authori[sz]|authenticat|permission|is_?admin|\bjwt\b|bearer|csrf|password|api[_-]?key|access[_-]?token|\bsecret\b|\blog_?in\b|\blog_?out\b|require_?auth|login_required|current_?user|\bowner_?id\b/i],
    // A permission check (`canShareOutside(role)`, `canEdit(user)`); not in a
    // doc.
    codeLines: [/\bcan[A-Z]\w*\(/],
  },
  {
    kind: 'request input',
    paths: [],
    lines: [
      /\b(req|request)\.(query|params|body|args|form|files|cookies|GET|POST)\b/,
      /\bURLSearchParams\b/,
      /\bsearchParams\b/,
      /\bquery\.get\(/,
    ],
  },
  {
    kind: 'file access',
    paths: [],
    lines: [
      /\b(readFile|readFileSync|createReadStream|createWriteStream|writeFile|writeFileSync|unlink|unlinkSync|rmSync|sendFile|send_file|FileResponse)\(/,
      /\bres\.download\(/,
    ],
  },
  {
    kind: 'outbound request',
    paths: [],
    lines: [
      /\burlopen\(/,
      /\b(requests|httpx)\.(get|post|put|patch|delete|request)\(/,
      /\baxios[.(]/,
      /\bhttps?\.request\(/,
      // A fetch of anything but a path of the app's own API.
      /\bfetch\(\s*(?!["'`]\/)/,
    ],
  },
  {
    kind: 'route handler',
    paths: ['**/routes/**', '**/api/**', '**/handlers/**', '**/controllers/**', '**/views.py', '**/urls.py', '**/route.*'],
    lines: [
      /@\w+\.(get|post|put|patch|delete|route|api_route)\(/,
      /\b(app|router|server)\.(get|post|put|patch|delete|all|use|route)\(/,
      /export\s+(async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/,
      /\bAPIRouter\(/,
      /@(Get|Post|Put|Patch|Delete|Controller)\(/,
    ],
  },
].map((boundary) => ({ codeLines: [], ...boundary, paths: boundary.paths.map(globToRegExp) }));
const PUBLISH = /pypa\/gh-action-pypi-publish|twine\s+upload|uv\s+publish|poetry\s+publish|flit\s+publish/;

const parseArgs = (argv) => {
  const options = { depth: 'auto', surfaces: [], full: false };
  for (let at = 0; at < argv.length; at++) {
    const flag = argv[at];
    const value = () => {
      const next = argv[++at];
      if (next === undefined || next.startsWith('--')) throw new Error(`${flag} needs a value`);
      return next;
    };
    if (flag === '--base') options.base = value();
    else if (flag === '--head') options.head = value();
    else if (flag === '--depth') options.depth = value();
    else if (flag === '--risk') options.risk = value();
    else if (flag === '--surfaces') options.surfaces = value().split(',').map((s) => s.trim()).filter(Boolean);
    else if (flag === '--repo') options.repo = value();
    else if (flag === '--full') options.full = true;
    else if (flag === '--spec') options.spec = true;
    else if (flag === '--ceiling') options.ceiling = value();
    else if (flag === '--models') options.models = value();
    else if (flag === '--agents') options.agents = value();
    else if (flag === '--audit') {
      options.audit = [];
      while (argv[at + 1] !== undefined && !argv[at + 1].startsWith('--')) options.audit.push(argv[++at]);
      if (!options.audit.length) throw new Error('--audit needs a path');
    } else throw new Error(`unknown argument ${flag}`);
  }
  if (options.audit) {
    if (options.base || options.head || options.depth !== 'auto') throw new Error('--audit takes no --base, --head or --depth: it reads the files at HEAD, at standard depth');
    options.base = 'HEAD';
  }
  if (!options.base) throw new Error('--base is required');
  if (!['auto', ...DEPTHS].includes(options.depth)) throw new Error(`--depth must be auto, quick, standard or deep`);
  if (options.risk && !['low', 'medium', 'high'].includes(options.risk)) throw new Error('--risk must be low, medium or high');
  options.settings = { ceiling: readSetting('ceiling', options.ceiling), models: readSetting('models', options.models), agents: readSetting('agents', options.agents) };
  return options;
};

class RuleError extends Error {}

const selectReviewers = async (options) => {
  const attempt = (fn) => {
    try {
      return fn();
    } catch {
      return null;
    }
  };
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: options.repo ? resolve(options.repo) : process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const gitRoot = (...argv) =>
    execFileSync('git', ['-c', 'core.quotePath=false', ...argv], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
  if (attempt(() => gitRoot('rev-parse', '--verify', '--quiet', `${options.base}^{commit}`)) === null)
    throw new RuleError(`the base ${options.base} is not a commit`);
  const presets = JSON.parse(readFileSync(PRESETS_FILE, 'utf8'));
  // The security reviewer's default model and effort: its entry in roles.json.
  const securityRole = JSON.parse(readFileSync(ROLES_FILE, 'utf8')).roles['security-reviewer'];

  // The rules, from the base.
  const atBase = (path) => attempt(() => gitRoot('show', `${options.base}:${path}`));
  const reviewMdText = atBase('REVIEW.md');
  const reviewMd = sections(reviewMdText ?? '');
  const sensitive = bulletsUnder(reviewMd, 'sensitive paths').map((rule) => ({ rule, test: pathRule(rule) }));
  const skipRules = bulletsUnder(reviewMd, 'skip').map((rule) => ({ rule, test: pathRule(rule) }));
  let floor = 'quick';
  const cardinal = atBase('cardinal.json');
  if (cardinal !== null) {
    let parsed;
    try {
      parsed = JSON.parse(cardinal);
    } catch {
      throw new RuleError(`cardinal.json on ${options.base} does not parse`);
    }
    if (parsed.depth !== undefined) {
      if (!DEPTHS.includes(parsed.depth)) throw new RuleError(`cardinal.json on ${options.base}: depth must be quick, standard or deep`);
      floor = parsed.depth;
    }
  }

  // The change.
  let diff;
  let numstat;
  let untracked = [];
  const readNew = options.head ? (path) => attempt(() => gitRoot('show', `${options.head}:${path}`)) : (path) => attempt(() => readFileSync(join(root, path), 'utf8'));
  if (options.audit) {
    // Every tracked file under the paths, read as it stands: each of its
    // lines counts as added. A binary file has no lines.
    diff = '';
    numstat = '';
    untracked = gitRoot('ls-files', '-z', '--', ...options.audit).split('\0').filter(Boolean);
  } else if (options.head) {
    const range = `${options.base}...${options.head}`;
    diff = gitRoot('diff', '--no-color', '--no-ext-diff', '--no-renames', '--unified=0', range);
    numstat = gitRoot('diff', '--no-renames', '--numstat', range);
  } else {
    const mergeBase = gitRoot('merge-base', options.base, 'HEAD').trim();
    diff = gitRoot('diff', '--no-color', '--no-ext-diff', '--no-renames', '--unified=0', mergeBase);
    numstat = gitRoot('diff', '--no-renames', '--numstat', mergeBase);
    untracked = gitRoot('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean);
  }
  const added = addedLines(diff);
  const removed = removedLines(diff);
  const changed = new Map();
  for (const line of numstat.split('\n').filter(Boolean)) {
    const [plus, minus, ...rest] = line.split('\t');
    changed.set(rest.join('\t'), plus === '-' ? 0 : Number(plus) + Number(minus));
  }
  for (const path of untracked) {
    const text = readNew(path) ?? '';
    const lines = text === '' || text.includes('\0') ? [] : text.replace(/\n$/, '').split('\n');
    changed.set(path, lines.length);
    added.set(path, new Map(lines.map((line, index) => [index + 1, line])));
  }

  // Skipped files, with the reason.
  const skipped = [];
  const paths = [...changed.keys()].sort();
  const generated = new Set();
  if (paths.length) {
    const source = options.head ? [`--source=${options.head}`] : [];
    const attrs = attempt(() => gitRoot('check-attr', ...source, 'linguist-generated', '--', ...paths)) ?? '';
    for (const line of attrs.split('\n')) {
      const match = line.match(/^(.*): linguist-generated: (set|true)$/);
      if (match) generated.add(match[1]);
    }
  }
  // The review's own working state is left out, but a file under .mochi/
  // that git tracks is reviewed like any other: a change that commits one
  // (a registry entry, say) must not hide it.
  const trackedState = new Set(
    [
      ...gitRoot('ls-files', '-z', '--', '.mochi').split('\0'),
      ...(options.head ? gitRoot('ls-tree', '-r', '-z', '--name-only', options.head, '--', '.mochi').split('\0') : []),
    ].filter(Boolean),
  );
  const kept = paths.filter((path) => {
    const name = path.split('/').pop();
    let why = null;
    if (WORKING_STATE.test(path) && !trackedState.has(path)) why = 'working state';
    else if (LOCKFILES.has(name)) why = 'lockfile';
    else if (generated.has(path) || GENERATED.some((pattern) => pattern.test(path))) why = 'generated';
    else {
      const rule = skipRules.find(({ test }) => test.test(path));
      if (rule) why = `REVIEW.md skip: ${rule.rule}`;
    }
    if (why) skipped.push(`${path} (${why})`);
    return !why;
  });

  // Trust boundaries, per file.
  const manifests = new Map();
  const publishedPython = (() => {
    const workflows = attempt(() => (options.head ? gitRoot('ls-tree', '-r', '--name-only', options.head, '--', '.github/workflows') : gitRoot('ls-files', '.github/workflows'))) ?? '';
    return workflows.split('\n').filter(Boolean).some((path) => PUBLISH.test(readNew(path) ?? ''));
  })();
  const nearestManifest = (path) => {
    const parts = path.split('/').slice(0, -1);
    for (let depth = parts.length; depth >= 0; depth--) {
      const dir = parts.slice(0, depth).join('/');
      for (const name of ['package.json', 'pyproject.toml']) {
        const file = dir ? `${dir}/${name}` : name;
        if (!manifests.has(file)) manifests.set(file, readNew(file));
        if (manifests.get(file) !== null) return { file, name, text: manifests.get(file) };
      }
    }
    return null;
  };
  const boundaries = (path) => {
    const lines = [...(added.get(path)?.values() ?? [])];
    const touched = [...lines, ...(removed.get(path)?.values() ?? [])];
    const found = [];
    const isDoc = language(path) === 'Docs';
    for (const boundary of BOUNDARIES) {
      const patterns = isDoc ? boundary.lines : [...boundary.lines, ...boundary.codeLines];
      if (boundary.paths.some((pattern) => pattern.test(path)) || touched.some((line) => patterns.some((pattern) => pattern.test(line))))
        found.push(`${boundary.kind}: ${path}`);
    }
    const exportsSomething = touched.some((line) => /^\s*export\b|module\.exports|^(def|class)\s+[A-Za-z]|__all__/.test(line));
    const manifest = exportsSomething ? nearestManifest(path) : null;
    if (manifest?.name === 'package.json') {
      let pkg = null;
      try {
        pkg = JSON.parse(manifest.text);
      } catch {
        found.push(`published package exports (${manifest.file} does not parse): ${path}`);
      }
      if (pkg && pkg.private !== true && (pkg.exports !== undefined || pkg.publishConfig !== undefined)) found.push(`published package exports: ${path}`);
    } else if (manifest?.name === 'pyproject.toml' && /^\[project\]/m.test(manifest.text) && publishedPython && /^(def|class)\s+[A-Za-z]|__all__/m.test(touched.join('\n')))
      found.push(`published package exports: ${path}`);
    return found;
  };

  // Areas.
  const byArea = new Map();
  // An audit is one area, named by its most common language and its paths.
  const auditName = () => {
    const count = new Map();
    for (const path of kept) count.set(language(path), (count.get(language(path)) ?? 0) + 1);
    const [top] = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? ['Files'];
    return `${top} — ${options.audit.join(' + ')}`;
  };
  for (const path of kept) {
    const name = options.audit ? auditName() : areaName(path);
    if (!byArea.has(name)) byArea.set(name, []);
    byArea.get(name).push(path);
  }
  const lineCount = (files) => files.reduce((sum, path) => sum + (changed.get(path) ?? 0), 0);
  let areas = [...byArea.entries()].map(([name, files]) => ({ name, files, lines: lineCount(files), boundary: files.flatMap(boundaries) }));
  const rank = (area) => (area.boundary.length ? 0 : UI.has(area.name.split(' — ')[0]) ? 2 : 1);
  areas.sort((a, b) => rank(a) - rank(b) || b.lines - a.lines || a.name.localeCompare(b.name));
  const total = lineCount(kept);

  // Depth.
  const hits = kept.flatMap((path) => sensitive.filter(({ test }) => test.test(path)).map(({ rule }) => `${path} (${rule})`));
  const reached = areas.filter((area) => area.boundary.length);
  let depth;
  let reason;
  if (options.audit) {
    depth = 'standard';
    reason = `an audit of ${options.audit.join(', ')}, ${kept.length} files`;
  } else if (options.depth !== 'auto') {
    depth = options.depth;
    reason = `forced by --depth ${options.depth}`;
  } else if (hits.length) {
    depth = 'deep';
    reason = `a sensitive path of REVIEW.md: ${hits.join(', ')}`;
  } else if (options.risk === 'high') {
    depth = 'deep';
    reason = 'risk high';
  } else if (total < SMALL && !reached.length && !options.full) {
    depth = 'quick';
    reason = `${total} lines, under ${SMALL}, and no trust boundary or sensitive path`;
  } else {
    depth = 'standard';
    const why = [`${total} lines`];
    if (options.full) why.push('a full review was asked');
    for (const area of reached) why.push(`the area ${area.name} reaches a trust boundary (${[...new Set(area.boundary.map((b) => b.split(':')[0]))].join(', ')})`);
    reason = why.join('; ');
  }
  // The user's ceiling caps the auto depth. A depth or a full review that
  // the request asks for is not capped.
  const ceiling = options.settings.ceiling.value;
  const cap = options.full && deeper('standard', ceiling) ? 'standard' : ceiling;
  let capped = null;
  if (!options.audit && options.depth === 'auto' && deeper(depth, cap)) {
    capped = depth;
    reason = `capped at ${cap} by review_depth: ${depth} for ${reason}`;
    depth = cap;
  }
  if (!options.audit && DEPTHS.indexOf(depth) < DEPTHS.indexOf(floor)) {
    reason = `${reason}; raised to ${floor}, the lowest depth of cardinal.json${deeper(floor, ceiling) ? `, over review_depth ${ceiling}` : ''}`;
    depth = floor;
  }
  const preset = presets[depth];
  const tier = options.settings.models.value;

  // Checklist items.
  const sources = [];
  if (existsSync(CORE_ITEMS)) sources.push({ plugin: 'mochi', items: CORE_ITEMS, stack: null });
  // The stack registry, outside the working tree (registry.mjs): a change
  // cannot bring an entry, and each entry names code to import.
  for (const entry of readRegistry(root, (text) => process.stderr.write(`select-reviewers: ${text}\n`))) {
    if (typeof entry.checklist !== 'string') continue;
    try {
      if (existsSync(entry.checklist) && inside(realpathSync(entry.root), realpathSync(entry.checklist)))
        sources.push({ plugin: entry.plugin ?? 'stack', items: entry.checklist, stack: entry.stack });
    } catch (error) {
      process.stderr.write(`select-reviewers: ${entry.plugin ?? 'a stack plugin'}: its checklist cannot be read (${error.code ?? error.message}); its items are skipped\n`);
    }
  }
  const items = [];
  for (const source of sources) {
    // A plugin's items.json that cannot be read or parsed is skipped on its own.
    let file;
    try {
      file = JSON.parse(readFileSync(source.items, 'utf8'));
    } catch (error) {
      process.stderr.write(`select-reviewers: ${source.plugin}: ${source.items} cannot be read (${error.code ?? error.message}); its items are skipped\n`);
      continue;
    }
    for (const item of file.items ?? []) items.push({ ...item, source, body: resolve(dirname(source.items), item.body) });
  }
  const stackModules = new Map();
  const stackHolds = async (item, files) => {
    if (!item.source.stack) {
      process.stderr.write(`select-reviewers: ${item.id} has a stack trigger, but ${item.source.plugin} has no stack module; it never matches\n`);
      return false;
    }
    if (!stackModules.has(item.source.stack)) stackModules.set(item.source.stack, await import(pathToFileURL(item.source.stack)).catch(() => null));
    const module = stackModules.get(item.source.stack);
    if (typeof module?.appliesTo !== 'function') {
      process.stderr.write(`select-reviewers: ${item.source.plugin}'s stack module has no appliesTo export; ${item.id} never matches\n`);
      return false;
    }
    return files.some((path) => module.appliesTo(dirname(join(root, path)), [].concat(item.trigger.requires ?? [])));
  };
  const matching = async (files) => {
    const lines = files.flatMap((path) => [...(added.get(path)?.values() ?? [])]);
    const gone = files.flatMap((path) => [...(removed.get(path)?.values() ?? [])]);
    const found = [];
    for (const item of items) {
      const trigger = item.trigger ?? {};
      const byPath = (trigger.paths ?? []).some((glob) => files.some((path) => globToRegExp(glob).test(path)));
      const byAdded = (trigger.added ?? []).some((pattern) => lines.some((line) => new RegExp(pattern).test(line)));
      const bySurface = (trigger.surfaces ?? []).some((surface) => options.surfaces.includes(surface));
      const byRemoved = (trigger.removed ?? []).some((pattern) => gone.some((line) => new RegExp(pattern).test(line)));
      const stackOnly = trigger.stack && !trigger.paths && !trigger.added && !trigger.removed && !trigger.surfaces && trigger.always === undefined;
      if (!(stackOnly || trigger.always === true || byPath || byAdded || byRemoved || bySurface)) continue;
      if (trigger.stack && !(await stackHolds(item, files))) continue;
      found.push(item);
    }
    const replaced = new Set(found.flatMap((item) => [].concat(item.replaces ?? [])));
    return found.filter((item) => !replaced.has(item.id));
  };
  // A finder in an audit reads the items for "audit"; in a review, for "finder".
  const reader = options.audit ? 'audit' : 'finder';
  const finderItems = (list) => list.filter((item) => (item.for ?? []).includes(reader));
  // Only important items count toward ITEM_CAP: the nits ride along.
  const importantItems = (list) => finderItems(list).filter((item) => item.hint !== 'nit');

  // Split an area whose finders would get more than ITEM_CAP important items.
  const split = async (area) => {
    const found = await matching(area.files);
    const important = importantItems(found);
    if (important.length <= ITEM_CAP) return [{ ...area, found }];
    // One file cannot be split, and an audit keeps its area whole: the
    // important items go to ceil(n/12) groups, each with its own finders on
    // the same files. Only the first group gets the nits, the security
    // reviewer and the items for it.
    if (options.audit || area.files.length < 2) {
      const rest = found.filter((item) => !important.includes(item));
      const count = Math.ceil(important.length / ITEM_CAP);
      const size = Math.ceil(important.length / count);
      return Array.from({ length: count }, (_, at) => ({ ...area, found: [...important.slice(at * size, (at + 1) * size), ...(at === 0 ? rest : [])], noSecurity: at > 0 }));
    }
    const half = Math.ceil(area.files.length / 2);
    const parts = [area.files.slice(0, half), area.files.slice(half)].map((files) => ({
      ...area,
      files,
      lines: lineCount(files),
      boundary: area.boundary.filter((entry) => files.some((path) => entry.endsWith(`: ${path}`))),
    }));
    return (await Promise.all(parts.map(split))).flat();
  };
  const expanded = [];
  for (const area of areas) {
    const parts = await split(area);
    const [label, folder] = area.name.split(' — ');
    parts.forEach((part, index) =>
      expanded.push({
        ...part,
        name: parts.length > 1 ? `${area.name} (part ${index + 1} of ${parts.length})` : area.name,
        labels: new Set([label]),
        folders: new Set([folder]),
        part: parts.length > 1,
      }),
    );
  }

  const securityOf = (area) =>
    area.noSecurity ? null : preset.security === 'always' ? `${depth} review` : area.boundary.length ? 'trust boundary' : options.surfaces.includes('security') ? 'surfaces: security' : null;
  // The agents that an area starts: its finders and its security reviewer.
  const agentsOf = (area) => preset.finders.length + (securityOf(area) ? 1 : 0);
  const planned = () => expanded.reduce((sum, area) => sum + agentsOf(area), options.spec ? 1 : 0);
  const budget = options.settings.agents.value;
  // Room for the vote on one Important finding, so that a round that fits
  // does not stop at its first vote.
  const room = preset.voters.length;
  const merged = [];
  const familyOf = (area) => new Set([...area.labels].map(family));
  while (planned() > budget - room) {
    const pairs = [];
    for (let a = 0; a < expanded.length; a++)
      for (let b = a + 1; b < expanded.length; b++) {
        const [one, two] = [expanded[a], expanded[b]];
        if (one.part || two.part) continue;
        const [first, second] = [familyOf(one), familyOf(two)];
        if (first.size !== 1 || second.size !== 1 || [...first][0] !== [...second][0]) continue;
        pairs.push([a, b, one.lines + two.lines]);
      }
    pairs.sort((x, y) => x[2] - y[2] || x[0] - y[0] || x[1] - y[1]);
    let done = false;
    for (const [a, b] of pairs) {
      const [one, two] = [expanded[a], expanded[b]];
      const files = [...one.files, ...two.files].sort();
      const found = await matching(files);
      if (importantItems(found).length > ITEM_CAP) continue;
      const labels = new Set([...one.labels, ...two.labels]);
      const folders = new Set([...one.folders, ...two.folders]);
      const area = {
        name: mergedName(labels, folders),
        files,
        lines: one.lines + two.lines,
        boundary: [...one.boundary, ...two.boundary],
        found,
        labels,
        folders,
        part: false,
      };
      const from = [...(one.from ?? [one.name]), ...(two.from ?? [two.name])].sort();
      area.from = from;
      for (const name of [one.name, two.name]) {
        const at = merged.findIndex((entry) => entry.name === name);
        if (at !== -1) merged.splice(at, 1);
      }
      merged.push({ name: area.name, from });
      expanded.splice(b, 1);
      expanded.splice(a, 1, area);
      done = true;
      break;
    }
    if (!done) break;
  }

  // Small areas, after the budget merge has joined each family: each
  // whole area under small-area.lines changed lines merges, smallest
  // first, into a small-change area of at most
  // small-area.group lines and ITEM_CAP important items, when the change
  // also has a larger area. Its items are the union of each part's own, so
  // one part's `replaces` never drops another part's item; its boundary is
  // every part's, so it keeps every security reason.
  const sizes = presets['small-area'];
  const small = expanded
    .filter((area) => !area.part && area.lines < sizes.lines)
    .sort((a, b) => a.lines - b.lines || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (small.length >= 2 && small.length < expanded.length) {
    const unionOf = (list) => [...new Map(list.flatMap((area) => area.found).map((item) => [item.id, item])).values()];
    const groups = [];
    for (const area of small) {
      const group = groups.at(-1);
      const fits = group && group.reduce((sum, entry) => sum + entry.lines, 0) + area.lines <= sizes.group && importantItems(unionOf([...group, area])).length <= ITEM_CAP;
      if (fits) group.push(area);
      else groups.push([area]);
    }
    for (const group of groups.filter((entry) => entry.length > 1)) {
      const labels = new Set(group.flatMap((area) => [...area.labels]));
      const folders = new Set(group.flatMap((area) => [...area.folders]));
      const from = group.map((area) => area.name).sort();
      const area = {
        name: mergedName(labels, folders),
        files: group.flatMap((entry) => entry.files).sort(),
        lines: group.reduce((sum, entry) => sum + entry.lines, 0),
        boundary: group.flatMap((entry) => entry.boundary),
        found: unionOf(group),
        labels,
        folders,
        part: false,
        from,
      };
      const at = expanded.indexOf(group[0]);
      for (const entry of group) expanded.splice(expanded.indexOf(entry), 1);
      expanded.splice(Math.min(at, expanded.length), 0, area);
      merged.push({ name: area.name, from });
    }
  }

  // Two merged areas can get the same name from the same labels and
  // folders: each gets a (group k of n) suffix, so their diff files and
  // states stay apart.
  const named = new Map();
  for (const area of expanded) named.set(area.name, [...(named.get(area.name) ?? []), area]);
  for (const [name, same] of named) {
    if (same.length < 2) continue;
    same.forEach((area, index) => {
      area.name = `${name} (group ${index + 1} of ${same.length})`;
      const entry = merged.find((candidate) => candidate.name === name && candidate.from.join('\n') === (area.from ?? []).join('\n'));
      if (entry) entry.name = area.name;
    });
  }

  const security = mapSpec(`${securityRole.model}/${securityRole.effort}`, 'security-reviewer', tier);
  areas = expanded.map(({ found, labels, folders, part, from, noSecurity, ...area }) => {
    const reason = securityOf({ ...area, noSecurity });
    const roles = preset.finders.map((spec) => ({ role: 'finder', ...modelOf(mapSpec(spec, 'finder', tier)) }));
    if (reason) roles.push({ role: 'security-reviewer', ...modelOf(security) });
    const listed = found
      .filter((item) => (item.for ?? []).some((who) => who === reader || (who === 'security' && reason)))
      .map((item) => ({ id: item.id, body: item.body, for: item.for }));
    return { ...area, items: listed, security: reason, roles };
  });
  const count = planned();

  return {
    depth,
    reason,
    capped,
    lines: total,
    areas,
    ...(options.spec && { spec: { role: 'finder', ...modelOf(mapSpec(preset.spec, 'finder', tier)) } }),
    voters: {
      'per-important': preset.voters.length,
      threshold: preset.threshold,
      models: preset.voters.map((spec) => modelOf(mapSpec(spec, 'verifier', tier))),
      shortcut: preset.voters.length > 1 ? 'found by 2 finders, or proposed pre-existing → 1 voter' : null,
    },
    skipped,
    'rules-from': options.base,
    audit: options.audit ?? null,
    'review-md': reviewMdText !== null,
    settings: options.settings,
    agents: { planned: count, budget, room, merged, over: count > budget },
  };
};

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(`select-reviewers: ${error.message}\n${USAGE}`);
  process.exit(2);
}
try {
  console.log(JSON.stringify(await selectReviewers(options), null, 2));
} catch (error) {
  console.error(`select-reviewers: ${error instanceof RuleError ? error.message : String(error.stderr || error.message).trim()}`);
  process.exit(1);
}

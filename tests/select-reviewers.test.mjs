import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, scaffold, sh, tempDir } from './eval-fixture.mjs';
import { plant } from './registry-fixture.mjs';
import { DEFAULTS } from '../plugins/mochi/skills/review/scripts/review-settings.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/skills/review/scripts/select-reviewers.mjs', import.meta.url));
const EVALS = fileURLToPath(new URL('../plugins/mochi/evals/', import.meta.url));

const write = (dir, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};
const lines = (count, text = 'line') => Array.from({ length: count }, (_, index) => `${text} ${index + 1}`).join('\n') + '\n';

// A repository with `base` committed on main, then a branch `feat/x` with
// `change` committed on it (or left uncommitted with `{ commit: false }`).
const repo = (base, change, { commit = true } = {}) => {
  const dir = tempDir('select-reviewers-');
  sh(dir, 'git init -q -b main && git config user.email shop@example.com && git config user.name Shop');
  write(dir, { 'README.md': '# Shop\n', ...base });
  sh(dir, 'git add -A && git commit -q -m base && git switch -q -c feat/x');
  write(dir, change);
  if (commit) sh(dir, 'git add -A && git commit -q -m change');
  return dir;
};
const select = (dir, args = []) => {
  const result = spawnSync(process.execPath, [SCRIPT, '--base', 'main', ...args], { cwd: dir, encoding: 'utf8', env: ENV });
  return { ...result, json: result.status === 0 ? JSON.parse(result.stdout) : undefined };
};
const withHead = (dir, args = []) => select(dir, ['--head', 'HEAD', ...args]);
// The settings that keep today's rules: no ceiling below deep, the presets'
// own models, and room for every area.
const TODAY = ['--ceiling', 'deep', '--models', 'balanced', '--agents', '40'];

test('a small change with no trust boundary gets a Quick review with one finder', () => {
  const dir = repo({}, { 'docs/shipping.md': lines(30) });
  const { json } = withHead(dir);
  assert.equal(json.depth, 'quick');
  assert.equal(json.reason, '30 lines, under 80, and no trust boundary or sensitive path');
  assert.equal(json.areas.length, 1);
  assert.equal(json.areas[0].name, 'Docs — docs/');
  assert.deepEqual(json.areas[0].roles, [{ role: 'finder', model: 'sonnet', effort: 'medium' }]);
  assert.equal(json.areas[0].security, null);
  assert.deepEqual(json.voters, { 'per-important': 1, threshold: 1, models: [{ model: 'sonnet', effort: 'medium' }], shortcut: null });
  assert.equal(json['rules-from'], 'main');
});

test('a small change that reaches a route handler gets a Standard review and the security reviewer', () => {
  const dir = repo({}, { 'server/orders.ts': "router.get('/orders/:id', load);\n" });
  const { json } = withHead(dir, TODAY);
  assert.equal(json.depth, 'standard');
  assert.match(json.reason, /the area TypeScript — server\/ reaches a trust boundary \(route handler\)/);
  assert.deepEqual(json.areas[0].boundary, ['route handler: server/orders.ts']);
  assert.equal(json.areas[0].security, 'trust boundary');
  assert.deepEqual(
    json.areas[0].roles.map(({ role, model, effort }) => `${role} ${model}/${effort}`),
    ['finder sonnet/high', 'finder opus/medium', 'security-reviewer opus/high'],
  );
  assert.equal(json.voters['per-important'], 3);
  assert.equal(json.voters.threshold, 2);
  assert.equal(json.voters.shortcut, 'found by 2 finders, or proposed pre-existing → 1 voter');
});

test('each trust boundary kind is found by its path or an added line', () => {
  const cases = {
    'database access': { 'shop/store.py': 'rows = cursor.execute(query)\n' },
    'auth or permissions': { 'shop/cart.py': 'if not user.is_admin:\n' },
    'route handler': { 'shop/api/cart.py': 'total = 1\n' },
  };
  for (const [kind, change] of Object.entries(cases)) {
    const { json } = withHead(repo({}, change));
    assert.equal(json.areas[0].boundary[0], `${kind}: ${Object.keys(change)[0]}`, kind);
  }
});

// The added lines of the review cases that need each kind, in the shop
// domain: a download by a name from the request, a fetch of a URL from the
// request, a role check, and an ORM query.
test('a file read, an outbound request, request input, a role check and an ORM query each reach a trust boundary', () => {
  const cases = [
    ['file access', { 'src/downloads.ts': 'export const download = (name: string) => readFile(join(INVOICES, name));\n' }],
    ['request input', { 'src/downloads.ts': 'const name = query.get("name") ?? "";\n' }],
    ['outbound request', { 'shop/webhooks.py': 'with urllib.request.urlopen(body["url"], timeout=5) as reply:\n' }],
    ['outbound request', { 'src/prices.ts': 'const reply = await fetch(priceUrl);\n' }],
    ['outbound request', { 'server/rates.js': 'const req = https.request(rateUrl, onReply);\n' }],
    ['outbound request', { 'server/stock.js': 'const { data } = await axios.get(stockUrl);\n' }],
    ['auth or permissions', { 'src/lists.ts': 'if (canEdit(user)) saveList(list);\n' }],
    ['auth or permissions', { 'src/access.ts': 'export const LIMIT = 3;\n' }],
    ['database access', { 'app/services/export_orders.rb': 'batch = Order.where(shop_id: shop_id).limit(100).to_a\n' }],
  ];
  for (const [kind, change] of cases) {
    const { json } = withHead(repo({}, change));
    const path = Object.keys(change)[0];
    assert.ok(json.areas[0].boundary.includes(`${kind}: ${path}`), `${kind} for ${path}: ${JSON.stringify(json.areas[0].boundary)}`);
    assert.equal(json.depth, 'standard', path);
  }
});

test("a fetch of the app's own API, a role named in a doc and an ARIA role stay a Quick review", () => {
  for (const change of [
    { 'web/cart.tsx': 'const reply = await fetch("/api/cart");\n' },
    { 'docs/team.md': 'The owner role can share a list outside the team.\n' },
    { 'web/Alert.tsx': 'export const Alert = () => <div role="alert">Saved</div>;\n' },
  ]) {
    const { json } = withHead(repo({}, change));
    assert.equal(json.depth, 'quick', JSON.stringify(change));
    assert.deepEqual(json.areas[0].boundary, []);
  }
});

test('a registry in the working tree is never read, tracked or not, and its stack module never runs', () => {
  const dir = repo({}, { 'src/cart.ts': 'export const total = 1;\n' });
  const plugin = join(dir, 'plugin');
  write(dir, {
    'plugin/checklist/items.json': JSON.stringify({ items: [{ id: 'x.y', title: 'x', for: 'finder', trigger: { stack: 'x' }, body: 'x.md' }] }),
    'plugin/checklist/x.md': 'x\n',
    'plugin/stack.mjs': `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(dir, 'ran.txt'))}, 'ran');\nexport const appliesTo = () => true;\n`,
    '.mochi/registry/shop.json': JSON.stringify({ plugin: 'shop', root: plugin, stack: join(plugin, 'stack.mjs'), checklist: join(plugin, 'checklist/items.json') }),
  });
  sh(dir, 'git add -A && git commit -q -m "a registry in the change"');
  const result = withHead(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(join(dir, 'ran.txt')), false, 'the stack module of a tracked registry ran');
  assert.ok(result.json.areas.some((area) => area.files.includes('.mochi/registry/shop.json')), 'a tracked .mochi file is reviewed');
});

test('a .mochi that a change makes a symbolic link is not read either, and its stack module never runs', () => {
  const dir = repo({}, { 'src/cart.ts': 'export const total = 1;\n' });
  const plugin = join(dir, 'plugin');
  write(dir, {
    'plugin/checklist/items.json': JSON.stringify({ items: [{ id: 'x.y', title: 'x', for: 'finder', trigger: { stack: 'x' }, body: 'x.md' }] }),
    'plugin/checklist/x.md': 'x\n',
    'plugin/stack.mjs': `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(dir, 'ran.txt'))}, 'ran');\nexport const appliesTo = () => true;\n`,
    'state/registry/shop.json': JSON.stringify({ plugin: 'shop', root: plugin, stack: join(plugin, 'stack.mjs'), checklist: join(plugin, 'checklist/items.json') }),
  });
  sh(dir, 'ln -s state .mochi && git add -A && git commit -q -m "a link for .mochi"');
  const result = withHead(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.json.areas.some((area) => area.files.includes('src/cart.ts')), 'the review still runs');
  assert.equal(existsSync(join(dir, 'ran.txt')), false, 'the stack module behind a linked .mochi ran');
});

test('a tracked .Mochi registry in another letter case is not read, and its stack module never runs', () => {
  const dir = repo({}, { 'src/cart.ts': 'export const total = 1;\n' });
  const plugin = join(dir, 'plugin');
  write(dir, {
    'plugin/checklist/items.json': JSON.stringify({ items: [{ id: 'x.y', title: 'x', for: 'finder', trigger: { stack: 'x' }, body: 'x.md' }] }),
    'plugin/checklist/x.md': 'x\n',
    'plugin/stack.mjs': `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(dir, 'ran.txt'))}, 'ran');\nexport const appliesTo = () => true;\n`,
    '.Mochi/registry/evil.json': JSON.stringify({ plugin: 'evil', root: plugin, stack: join(plugin, 'stack.mjs'), checklist: join(plugin, 'checklist/items.json') }),
  });
  sh(dir, 'git add -A && git commit -q -m "a registry in another case"');
  const result = withHead(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.json.areas.some((area) => area.files.includes('src/cart.ts')), 'the review still runs');
  assert.equal(existsSync(join(dir, 'ran.txt')), false, 'the stack module of a .Mochi registry ran');
});

test('a committed plan in the old .plans/ is still working state: a small docs change with one stays a Quick review', () => {
  const dir = repo({}, { 'docs/shipping.md': lines(10), '.plans/20261217-shipping.md': lines(60) });
  const { json } = withHead(dir);
  assert.equal(json.depth, 'quick');
  assert.ok(json.skipped.some((entry) => JSON.stringify(entry).includes('.plans/20261217-shipping.md')));
});

test('the output says whether the base has a REVIEW.md', () => {
  assert.equal(withHead(repo({}, { 'src/a.ts': 'export const a = 1;\n' })).json['review-md'], false);
  assert.equal(withHead(repo({ 'REVIEW.md': '# Review\n' }, { 'src/a.ts': 'export const a = 1;\n' })).json['review-md'], true);
});

// The depth and the security reviewer that each review case expects, from
// its own fixture: a case that tests a trust boundary must reach one.
test('each review case fixture gets the depth and the security reviewer its case expects', () => {
  const standardWithSecurity = new Set([
    'review-flags-a-download-path-from-the-request',
    'review-flags-a-fetch-of-a-url-from-the-request',
    'review-flags-a-secret-in-the-client-bundle',
    'review-flags-an-order-read-without-an-owner-check',
    'review-flags-sql-built-from-input',
    'review-resumes-from-the-findings-file',
    'review-gives-the-data-items-on-a-query',
    'review-runs-the-panel-at-a-trust-boundary',
  ]);
  const standardOnly = new Set(['review-caps-a-sensitive-path-at-standard', 'review-flags-a-package-without-its-claude-md']);
  const cases = readdirSync(EVALS).filter((name) => name.startsWith('review-'));
  assert.ok(cases.length > 20, `only ${cases.length} review cases`);
  for (const name of cases) {
    const dir = scaffold(name);
    const base = spawnSync('git', ['rev-parse', '--abbrev-ref', 'origin/HEAD'], { cwd: dir, encoding: 'utf8', env: ENV }).stdout.trim() || 'main';
    const { json, stderr } = select(dir, ['--base', base]);
    assert.ok(json, `${name}: ${stderr}`);
    const security = json.areas.some((area) => area.security);
    const expected = standardWithSecurity.has(name) ? 'standard+security' : standardOnly.has(name) ? 'standard' : 'quick';
    assert.equal(`${json.depth}${security ? '+security' : ''}`, expected, name);
  }
});

test('removing an auth check reaches the trust boundary too', () => {
  const dir = repo({ 'shop/cart.ts': 'requireAuth(request);\nconst total = 1;\n' }, { 'shop/cart.ts': 'const total = 1;\n' });
  const { json } = withHead(dir);
  assert.deepEqual(json.areas[0].boundary, ['auth or permissions: shop/cart.ts']);
  assert.equal(json.depth, 'standard');
});

test('working state under .mochi/reviews/, .mochi/plans/ and .mochi/ is never part of the change', () => {
  const dir = repo({}, { 'docs/a.md': 'a\n', '.mochi/reviews/REV-20261216-42.md': lines(100) }, { commit: false });
  const { json } = select(dir);
  assert.deepEqual(json.skipped, ['.mochi/reviews/REV-20261216-42.md (working state)']);
  assert.equal(json.lines, 1);
});

test('an export of a published npm package is a trust boundary; a private one, or a line that exports nothing, is not', () => {
  const published = repo({ 'lib/package.json': '{"name":"shop-lib","publishConfig":{"access":"public"}}\n' }, { 'lib/index.js': 'export const fee = 2;\n', 'lib/util.js': 'const rate = 1;\n' });
  assert.deepEqual(withHead(published).json.areas[0].boundary, ['published package exports: lib/index.js']);
  const internal = repo({ 'lib/package.json': '{"name":"shop-lib","private":true,"exports":"./index.js"}\n' }, { 'lib/index.js': 'export const fee = 2;\n' });
  assert.deepEqual(withHead(internal).json.areas[0].boundary, []);
});

test('removing an export of a published package reaches the trust boundary', () => {
  const dir = repo({ 'lib/package.json': '{"name":"shop-lib","exports":"./index.js"}\n', 'lib/index.js': 'export const fee = 2;\nconst rate = 1;\n' }, { 'lib/index.js': 'const rate = 1;\n' });
  assert.deepEqual(withHead(dir).json.areas[0].boundary, ['published package exports: lib/index.js']);
});

test('a public function of a package that a workflow uploads to PyPI is a trust boundary', () => {
  const dir = repo(
    { 'pyproject.toml': '[project]\nname = "shop-lib"\n', '.github/workflows/release.yml': 'steps:\n  - uses: pypa/gh-action-pypi-publish@release/v1\n' },
    { 'shop_lib/fees.py': 'def fee():\n    return 2\n' },
  );
  assert.deepEqual(withHead(dir).json.areas[0].boundary, ['published package exports: shop_lib/fees.py']);
});

test('with --head, the manifests come from head, not from the working tree', () => {
  const dir = repo({ 'lib/package.json': '{"name":"shop-lib","private":true}\n' }, { 'lib/package.json': '{"name":"shop-lib","exports":"./index.js"}\n', 'lib/index.js': 'export const fee = 2;\n' });
  sh(dir, 'git switch -q main');
  const { json } = select(dir, ['--head', 'feat/x']);
  assert.deepEqual(json.areas[0].boundary, ['published package exports: lib/index.js']);
});

test('a manifest that does not parse counts as a trust boundary', () => {
  const dir = repo({ 'lib/package.json': '{"name": \n' }, { 'lib/index.js': 'export const fee = 2;\n' });
  const { json } = withHead(dir);
  assert.deepEqual(json.areas[0].boundary, ['published package exports (lib/package.json does not parse): lib/index.js']);
  assert.equal(json.depth, 'standard');
});

test('a sensitive path of REVIEW.md on the base forces Deep, also when the change removes the rule', () => {
  const rules = '# Review\n\n## Sensitive paths (always a Deep review)\n- `server/billing/`\n';
  const dir = repo({ 'REVIEW.md': rules }, { 'server/billing/fees.ts': 'const fee = 2;\n', 'REVIEW.md': '# Review\n' });
  const { json } = withHead(dir, TODAY);
  assert.equal(json.depth, 'deep');
  assert.equal(json.reason, 'a sensitive path of REVIEW.md: server/billing/fees.ts (server/billing/)');
  for (const area of json.areas) assert.equal(area.security, 'deep review');
  assert.equal(json.areas[0].roles.filter(({ role }) => role === 'finder').length, 3);
});

test('a folder rule of REVIEW.md is a plain prefix: regex characters and a backslash in it match only themselves', () => {
  const rules = '## Sensitive paths\n- `server/bill+ing/`\n- `server/a\\b/`\n';
  const literal = repo({ 'REVIEW.md': rules }, { 'server/bill+ing/fees.ts': 'const fee = 2;\n' });
  assert.equal(withHead(literal, TODAY).json.depth, 'deep');
  const other = repo({ 'REVIEW.md': rules }, { 'server/billling/fees.ts': 'const fee = 2;\n', 'server/ab/x.ts': 'const x = 1;\n' });
  assert.equal(withHead(other).json.depth, 'quick');
});

test('a sensitive path that only the change adds to REVIEW.md does not count', () => {
  const dir = repo({}, { 'server/billing/fees.ts': 'const fee = 2;\n', 'REVIEW.md': '## Sensitive paths\n- `server/billing/`\n' });
  assert.equal(withHead(dir).json.depth, 'quick');
});

test('80 lines with no trust boundary is no longer small', () => {
  const { json } = withHead(repo({}, { 'docs/a.md': lines(80) }));
  assert.equal(json.depth, 'standard');
  assert.equal(json.reason, '80 lines');
});

test('surfaces: security sends the security reviewer to an area with no trust boundary', () => {
  const { json } = withHead(repo({}, { 'docs/a.md': lines(5) }), ['--surfaces', 'security']);
  assert.equal(json.areas[0].security, 'surfaces: security');
  assert.deepEqual(json.areas[0].roles.at(-1), { role: 'security-reviewer', model: 'opus', effort: 'high' });
});

test('risk high gives Deep; --full turns a small change into Standard', () => {
  const dir = repo({}, { 'docs/a.md': lines(5) });
  assert.equal(withHead(dir, ['--risk', 'high', ...TODAY]).json.depth, 'deep');
  const full = withHead(dir, ['--full']).json;
  assert.equal(full.depth, 'standard');
  assert.match(full.reason, /a full review was asked/);
});

test("the depth is never below cardinal.json's, also when --depth asks for less", () => {
  const dir = repo({ 'cardinal.json': '{"format":1,"depth":"standard"}\n' }, { 'docs/a.md': lines(5), 'cardinal.json': '{"format":1,"depth":"quick"}\n' });
  const auto = withHead(dir).json;
  assert.equal(auto.depth, 'standard');
  assert.match(auto.reason, /raised to standard, the lowest depth of cardinal\.json$/);
  const forced = withHead(dir, ['--depth', 'quick']).json;
  assert.equal(forced.depth, 'standard');
  assert.equal(forced.reason, 'forced by --depth quick; raised to standard, the lowest depth of cardinal.json');
});

test('a cardinal.json that does not parse on the base exits 1', () => {
  const dir = repo({ 'cardinal.json': '{' }, { 'docs/a.md': 'a\n' });
  const result = withHead(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cardinal\.json on main does not parse/);
});

test('lockfiles, generated files and the Skip globs of REVIEW.md are left out with the reason', () => {
  const dir = repo(
    { 'REVIEW.md': '## Skip\n- `**/__snapshots__/**`\n- web/codegen/ — built by the generator\n', '.gitattributes': 'web/schema.ts linguist-generated\n' },
    {
      'package-lock.json': lines(500),
      'web/schema.ts': lines(300),
      'web/__snapshots__/cart.snap': lines(200),
      'web/cart.min.js': lines(100),
      'web/codegen/client.ts': lines(50),
      'docs/a.md': lines(10),
    },
  );
  const { json } = withHead(dir);
  assert.deepEqual(json.skipped, [
    'package-lock.json (lockfile)',
    'web/__snapshots__/cart.snap (REVIEW.md skip: **/__snapshots__/**)',
    'web/cart.min.js (generated)',
    'web/codegen/client.ts (REVIEW.md skip: web/codegen/)',
    'web/schema.ts (generated)',
  ]);
  assert.equal(json.lines, 10);
  assert.equal(json.depth, 'quick');
});

test('a Skip rule that only the change adds to REVIEW.md skips nothing', () => {
  const dir = repo({}, { 'docs/a.md': lines(5), 'REVIEW.md': '## Skip\n- `docs/**`\n' });
  const { json } = withHead(dir);
  assert.deepEqual(json.skipped, []);
  assert.ok(json.areas.some(({ files }) => files.includes('docs/a.md')));
});

test('without --head, uncommitted and untracked files are part of the change', () => {
  const dir = repo({ 'shop/cart.py': 'total = 0\n' }, { 'shop/cart.py': 'total = 1\n', 'shop/fees.py': 'fee = 2\nlimit = 3\n' }, { commit: false });
  const { json } = select(dir);
  assert.deepEqual(json.areas[0].files, ['shop/cart.py', 'shop/fees.py']);
  assert.equal(json.lines, 4);
});

test('areas are grouped by language and first folder, boundary areas first and UI last', () => {
  const dir = repo(
    {},
    {
      'web/Cart.tsx': lines(50),
      'shared/money.ts': lines(10),
      'server/orders.ts': "router.post('/orders', save);\n",
      'web/cart.ts': lines(5),
    },
  );
  const { json } = withHead(dir, TODAY);
  assert.deepEqual(
    json.areas.map(({ name }) => name),
    ['TypeScript — server/', 'TypeScript — shared/', 'TypeScript — web/', 'React — web/'],
  );
});

// Checklist items: a registry entry with a checklist file, as a stack plugin
// writes it, and a stack module with an appliesTo export, in a plugin with
// the layout that the registry checks.
const plugin = (dir, items, { appliesTo = 'true' } = {}) => {
  const root = tempDir('select-reviewers-plugin-');
  write(root, {
    'checklist/items.json': JSON.stringify({ format: 1, items }),
    'scripts/stack.mjs': appliesTo === null ? 'export const other = 1;\n' : `export const appliesTo = (dir, requires) => ${appliesTo};\n`,
    'scripts/skill-frontmatter.mjs': 'export const globToRegExp = () => /./;\n',
  });
  for (const item of items) write(root, { [`checklist/${item.body}`]: `# ${item.title}\n` });
  plant(dir, 'mochi-shop.json', { plugin: 'mochi-shop', root, stack: join(root, 'scripts/stack.mjs'), conventions: [], checklist: join(root, 'checklist/items.json') });
  return root;
};
// The ids of the planted plugin's items: the kit's own core items match these
// fixtures too, and are tested in tests/checklist-items.test.mjs.
const CORE = new Set(JSON.parse(readFileSync(fileURLToPath(new URL('../plugins/mochi/checklist/items.json', import.meta.url)), 'utf8')).items.map(({ id }) => id));
const own = (items) => items.map(({ id }) => id).filter((id) => !CORE.has(id));
const item = (id, trigger, extra = {}) => ({ id, title: id, domain: id.split('.')[0], for: ['finder'], hint: 'important', trigger, body: `${id}.md`, ...extra });

test('an item matches by path, by an added line, by a surface, or always', () => {
  const dir = repo({}, { 'shop/store.sql': 'SELECT 1;\n', 'shop/cart.py': 'total = 1\n' });
  const root = plugin(dir, [
    item('data.by-path', { paths: ['**/*.sql'] }),
    item('data.by-added', { added: ['\\bSELECT\\b'] }),
    item('ui.by-surface', { surfaces: ['ui'] }),
    item('tests.always', { always: true }),
    item('docs.never', { paths: ['docs/**'] }),
  ]);
  const { json } = withHead(dir, ['--surfaces', 'ui']);
  const area = json.areas.find(({ name }) => name === 'SQL — shop/');
  assert.deepEqual(
    own(area.items),
    ['data.by-path', 'data.by-added', 'ui.by-surface', 'tests.always'],
  );
  assert.equal(area.items.find(({ id }) => id === 'data.by-path').body, join(root, 'checklist/data.by-path.md'));
  const python = json.areas.find(({ name }) => name === 'Python — shop/');
  assert.deepEqual(own(python.items), ['ui.by-surface', 'tests.always']);
});

test('a stack item matches only where the stack module of its plugin says so', () => {
  const dir = repo({}, { 'web/cart.ts': 'const total = 1;\n' });
  plugin(dir, [item('conv.fluent', { always: true, stack: 'shop-ui' })], { appliesTo: 'dir.endsWith("/web")' });
  assert.deepEqual(own(withHead(dir).json.areas[0].items), ['conv.fluent']);
  const other = repo({}, { 'server/cart.ts': 'const total = 1;\n' });
  plugin(other, [item('conv.fluent', { always: true, stack: 'shop-ui' })], { appliesTo: 'dir.endsWith("/web")' });
  assert.deepEqual(own(withHead(other).json.areas[0].items), []);
});

test("a stack item passes its required packages to appliesTo, and a stack trigger alone is enough", () => {
  const dir = repo({}, { 'shop/api.py': 'total = 1\n' });
  plugin(dir, [item('api.paging', { stack: 'fastapi', requires: ['fastapi'] }), item('conv.python', { stack: 'python' })], { appliesTo: '!requires.length' });
  assert.deepEqual(own(withHead(dir).json.areas[0].items), ['conv.python']);
});

test('a stack item from a plugin with no appliesTo export never matches, and says so', () => {
  const dir = repo({}, { 'web/cart.ts': 'const total = 1;\n' });
  plugin(dir, [item('conv.fluent', { always: true, stack: 'shop-ui' })], { appliesTo: null });
  const result = withHead(dir);
  assert.deepEqual(own(result.json.areas[0].items), []);
  assert.match(result.stderr, /no appliesTo export; conv\.fluent never matches/);
});

test('an item that replaces another wins over it', () => {
  const dir = repo({}, { 'web/Cart.tsx': '<button />\n' });
  plugin(dir, [item('a11y.name', { paths: ['**/*.tsx'] }), item('a11y.fluent-name', { paths: ['**/*.tsx'] }, { replaces: 'a11y.name' })]);
  assert.deepEqual(own(withHead(dir).json.areas[0].items), ['a11y.fluent-name']);
});

// A change with one large area, so that its small areas merge.
const LARGE = { 'shop/orders.py': lines(250) };

test('small areas merge into one small-change area with the union of their files and items, next to a large area', () => {
  const dir = repo({}, { ...LARGE, 'docs/a.md': lines(40), 'script/run.sh': lines(20), 'config/shop.yml': lines(5) });
  plugin(dir, [item('docs.shop-claim', { paths: ['docs/**'] }), item('code.shop-script', { paths: ['script/**'] })]);
  const { json } = withHead(dir, TODAY);
  assert.deepEqual(json.areas.map(({ name }) => name), ['Python — shop/', 'Config + Docs + Shell — config/ + docs/ + script/']);
  const small = json.areas[1];
  assert.deepEqual(small.files, ['config/shop.yml', 'docs/a.md', 'script/run.sh']);
  assert.equal(small.lines, 65);
  assert.deepEqual(own(small.items).sort(), ['code.shop-script', 'docs.shop-claim']);
  assert.deepEqual(json.agents.merged, [{ name: small.name, from: ['Config — config/', 'Docs — docs/', 'Shell — script/'] }]);
  assert.equal(json.agents.planned, 2 * 2);
});

test("a merged area keeps each part's own items: one part's replaces never drops another part's item", () => {
  const dir = repo({}, { ...LARGE, 'web/Cart.tsx': '<Button onClick={save} />\n', 'shop-ui/List.vue': '<button @click="save" />\n' });
  plugin(dir, [
    item('ui.shop-focus', { paths: ['**/*.tsx', '**/*.vue'] }),
    item('ui.shop-fluent-focus', { paths: ['**/*.tsx'] }, { replaces: 'ui.shop-focus' }),
  ]);
  const { json } = withHead(dir, TODAY);
  const small = json.areas.find(({ files }) => files.includes('web/Cart.tsx'));
  assert.deepEqual(small.files, ['shop-ui/List.vue', 'web/Cart.tsx']);
  assert.deepEqual(own(small.items).sort(), ['ui.shop-fluent-focus', 'ui.shop-focus']);
});

test('a small area with a trust boundary gives the merged area the security reviewer and its boundary', () => {
  const dir = repo({}, { ...LARGE, 'server/orders.ts': "router.get('/orders/:id', load);\n", 'docs/a.md': lines(10) });
  const { json } = withHead(dir, TODAY);
  const small = json.areas.find(({ files }) => files.includes('server/orders.ts'));
  assert.deepEqual(small.files, ['docs/a.md', 'server/orders.ts']);
  assert.deepEqual(small.boundary, ['route handler: server/orders.ts']);
  assert.equal(small.security, 'trust boundary');
  assert.ok(small.roles.some(({ role }) => role === 'security-reviewer'));
});

test('small areas stay apart in a change of only small areas, and one small area stays as it is', () => {
  const only = repo({}, { 'docs/a.md': lines(90), 'script/run.sh': lines(20) });
  assert.deepEqual(withHead(only, TODAY).json.areas.map(({ name }) => name).sort(), ['Docs — docs/', 'Shell — script/']);
  const one = repo({}, { ...LARGE, 'docs/a.md': lines(40) });
  const { json } = withHead(one, TODAY);
  assert.deepEqual(json.areas.map(({ name }) => name), ['Python — shop/', 'Docs — docs/']);
  assert.deepEqual(json.agents.merged, []);
});

test('small areas past the group cap start a second group', () => {
  const dir = repo({}, { ...LARGE, 'docs/a.md': lines(150), 'script/run.sh': lines(160), 'config/shop.yml': lines(170) });
  const { json } = withHead(dir, TODAY);
  // 150 + 160 fit in 400; 170 more would not.
  assert.deepEqual(json.areas.map(({ name }) => name).sort(), ['Config — config/', 'Docs + Shell — docs/ + script/', 'Python — shop/']);
});

test('two merged areas with the same name get a group suffix', () => {
  const dir = repo({}, { ...LARGE, 'a/x.md': lines(150), 'b/run.sh': lines(160), 'b/x.md': lines(170), 'a/run.sh': lines(180) });
  const { json } = withHead(dir, TODAY);
  const names = json.areas.map(({ name }) => name);
  assert.deepEqual(names, ['Python — shop/', 'Docs + Shell — a/ + b/ (group 1 of 2)', 'Docs + Shell — a/ + b/ (group 2 of 2)']);
  assert.deepEqual(json.agents.merged.map(({ name }) => name), names.slice(1));
});

test('security items go to an area only when the security reviewer runs there', () => {
  const dir = repo({}, { 'server/orders.ts': "router.get('/orders', list);\n", 'docs/a.md': 'a\n' });
  plugin(dir, [item('security.owner-check', { always: true }, { for: ['security'] }), item('tests.audit-only', { always: true }, { for: ['audit'] })]);
  const { json } = withHead(dir);
  const server = json.areas.find(({ name }) => name === 'TypeScript — server/');
  const docs = json.areas.find(({ name }) => name === 'Docs — docs/');
  assert.deepEqual(own(server.items), ['security.owner-check']);
  assert.deepEqual(own(docs.items), []);
});

test('an area with more than 12 finder items is split by its files', () => {
  const change = {};
  const items = [];
  for (let n = 1; n <= 8; n++) {
    change[`shop/a${n}.py`] = 'total = 1\n';
    items.push(item(`code.a${n}`, { paths: [`shop/a${n}.py`] }), item(`code.b${n}`, { paths: [`shop/a${n}.py`] }));
  }
  const dir = repo({}, change);
  plugin(dir, items);
  const { json } = withHead(dir);
  assert.deepEqual(
    json.areas.map(({ name, files, items: found }) => [name, files.length, found.length]),
    [
      ['Python — shop/ (part 1 of 2)', 4, 8],
      ['Python — shop/ (part 2 of 2)', 4, 8],
    ],
  );
});

test('a base that is not a commit exits 1, and wrong arguments exit 2', () => {
  const dir = repo({}, { 'docs/a.md': 'a\n' });
  const missing = spawnSync(process.execPath, [SCRIPT, '--base', 'nope'], { cwd: dir, encoding: 'utf8', env: ENV });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /the base nope is not a commit/);
  const wrong = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8', env: ENV });
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--base is required/);
});

// The user's settings: review_depth, review_models and review_agents.

test('with no settings, a sensitive path gets a standard review on cheap models, and the reason says what the cap held back', () => {
  const rules = '## Sensitive paths\n- `server/billing/`\n';
  const dir = repo({ 'REVIEW.md': rules }, { 'server/billing/fees.ts': 'const fee = 2;\n' });
  const { json } = withHead(dir);
  assert.equal(json.depth, 'standard');
  assert.equal(json.capped, 'deep');
  assert.equal(json.reason, 'capped at standard by review_depth: deep for a sensitive path of REVIEW.md: server/billing/fees.ts (server/billing/)');
  assert.deepEqual(
    json.areas[0].roles.map(({ role, model, effort }) => `${role} ${model}/${effort}`),
    ['finder sonnet/high', 'finder sonnet/medium'],
  );
  assert.deepEqual(json.voters.models.map(({ model }) => model), ['sonnet', 'sonnet', 'sonnet']);
  assert.deepEqual(json.settings, {
    ceiling: { value: 'standard', from: 'default' },
    models: { value: 'cheap', from: 'default' },
    agents: { value: DEFAULTS.agents, from: 'default' },
  });
});

test('cheap keeps the security reviewer on Opus', () => {
  const { json } = withHead(repo({}, { 'server/orders.ts': "router.get('/orders/:id', load);\n" }));
  assert.deepEqual(json.areas[0].roles.at(-1), { role: 'security-reviewer', model: 'opus', effort: 'high' });
});

test('a placeholder that was not filled in takes the default', () => {
  const dir = repo({ 'REVIEW.md': '## Sensitive paths\n- `server/`\n' }, { 'server/fees.ts': 'const fee = 2;\n' });
  const { json } = withHead(dir, ['--ceiling', '${user_config.review_depth}', '--models', '${user_config.review_models}', '--agents', '${user_config.review_agents}']);
  assert.equal(json.depth, 'standard');
  assert.equal(json.settings.ceiling.from, 'default');
  assert.equal(json.settings.agents.value, DEFAULTS.agents);
});

test('a depth that the request asks for is not capped', () => {
  const dir = repo({}, { 'docs/a.md': lines(5) });
  const { json } = withHead(dir, ['--depth', 'deep', '--ceiling', 'quick']);
  assert.equal(json.depth, 'deep');
  assert.equal(json.capped, null);
  assert.equal(json.reason, 'forced by --depth deep');
});

test('a full review that the request asks for is standard under a quick ceiling', () => {
  const { json } = withHead(repo({}, { 'docs/a.md': lines(5) }), ['--full', '--ceiling', 'quick']);
  assert.equal(json.depth, 'standard');
});

test('a quick ceiling caps a standard review', () => {
  const { json } = withHead(repo({}, { 'server/orders.ts': "router.get('/orders/:id', load);\n" }), ['--ceiling', 'quick']);
  assert.equal(json.depth, 'quick');
  assert.equal(json.capped, 'standard');
  assert.match(json.reason, /^capped at quick by review_depth: standard for /);
});

test("cardinal.json's depth wins over the user's ceiling, and the reason says so", () => {
  const dir = repo({ 'cardinal.json': '{"format":1,"depth":"standard"}\n' }, { 'docs/a.md': lines(20) });
  const { json } = withHead(dir, ['--ceiling', 'quick']);
  assert.equal(json.depth, 'standard');
  assert.equal(json.reason, '20 lines, under 80, and no trust boundary or sensitive path; raised to standard, the lowest depth of cardinal.json, over review_depth quick');
});

test('thorough goes one step up each role ladder from the presets', () => {
  const { json } = withHead(repo({}, { 'server/orders.ts': "router.get('/orders/:id', load);\n" }), ['--models', 'thorough']);
  assert.deepEqual(
    json.areas[0].roles.map(({ role, model, effort }) => `${role} ${model}/${effort}`),
    ['finder opus/medium', 'finder opus/high', 'security-reviewer opus/xhigh'],
  );
  assert.deepEqual(json.voters.models.map(({ model, effort }) => `${model}/${effort}`), ['opus/medium', 'opus/medium', 'opus/high']);
});

test('the round is counted, and the smallest areas of a family merge until one vote fits', () => {
  const dir = repo(
    {},
    {
      'web/Cart.tsx': lines(50),
      'shared/money.ts': lines(10),
      'server/orders.ts': "router.post('/orders', save);\n",
      'web/cart.ts': lines(5),
    },
  );
  const { json } = withHead(dir, ['--agents', '8']);
  // 9 agents: 4 areas × 2 finders + 1 security reviewer. A budget of 8
  // keeps 3 for one vote, so they merge to 5.
  assert.deepEqual(
    json.areas.map(({ name }) => name),
    ['TypeScript — server/ + shared/ + web/', 'React — web/'],
  );
  assert.deepEqual(json.areas[0].files, ['server/orders.ts', 'shared/money.ts', 'web/cart.ts']);
  assert.equal(json.areas[0].security, 'trust boundary');
  assert.deepEqual(json.agents, {
    planned: 5,
    budget: 8,
    room: 3,
    merged: [{ name: 'TypeScript — server/ + shared/ + web/', from: ['TypeScript — server/', 'TypeScript — shared/', 'TypeScript — web/'] }],
    over: false,
  });
});

test('areas of different families never merge, and a round that cannot fit is over', () => {
  const dir = repo({}, { 'shop/cart.py': lines(50), 'web/cart.ts': lines(50) });
  const { json } = withHead(dir, ['--agents', '3']);
  assert.equal(json.areas.length, 2);
  assert.deepEqual(json.agents, { planned: 4, budget: 3, room: 3, merged: [], over: true });
});

test('the parts of a split area never merge, and no merge goes past 12 items', () => {
  const change = {};
  const items = [];
  for (let n = 1; n <= 8; n++) {
    change[`shop/a${n}.py`] = 'total = 1\n';
    items.push(item(`code.a${n}`, { paths: [`shop/a${n}.py`] }), item(`code.b${n}`, { paths: [`shop/a${n}.py`] }));
  }
  for (let n = 1; n <= 7; n++) {
    change[`lib/c${n}.py`] = 'total = 1\n';
    items.push(item(`code.c${n}`, { paths: [`lib/c${n}.py`] }));
  }
  const dir = repo({}, change);
  plugin(dir, items);
  const { json } = withHead(dir, ['--depth', 'standard', '--agents', '3']);
  assert.deepEqual(json.areas.map(({ name }) => name).sort(), ['Python — lib/', 'Python — shop/ (part 1 of 2)', 'Python — shop/ (part 2 of 2)']);
  assert.equal(json.agents.over, true);
});

test('one file over 12 important items splits them into ceil(n/12) groups; the nits and the security reviewer go to the first', () => {
  const items = [];
  for (let n = 1; n <= 30; n++) items.push(item(`code.x${String(n).padStart(2, '0')}`, { paths: ['server/orders.ts'] }, { hint: n <= 4 ? 'nit' : 'important' }));
  const dir = repo({}, { 'server/orders.ts': "router.get('/orders/:id', load);\n" });
  plugin(dir, items);
  const { json } = withHead(dir);
  const parts = json.areas.filter(({ name }) => name.startsWith('TypeScript — server/'));
  assert.deepEqual(parts.map(({ name, files }) => [name, files]), [1, 2, 3].map((n) => [`TypeScript — server/ (part ${n} of 3)`, ['server/orders.ts']]));
  const hintsOf = (part) => own(part.items).map((id) => items.find((entry) => entry.id === id).hint);
  for (const part of parts) assert.ok(hintsOf(part).filter((hint) => hint === 'important').length <= 12, part.name);
  assert.equal(own(parts.flatMap((part) => part.items)).length, 30);
  assert.deepEqual(parts.map((part) => hintsOf(part).filter((hint) => hint === 'nit').length), [4, 0, 0]);
  assert.deepEqual(parts.map(({ security }) => security), ['trust boundary', null, null]);
  assert.equal(json.agents.planned, 3 * 2 + 1);
});

test('nit items never split an area: 12 important and 10 nits on one file stay one area', () => {
  const items = [];
  for (let n = 1; n <= 22; n++) items.push(item(`code.y${String(n).padStart(2, '0')}`, { paths: ['server/orders.ts'] }, { hint: n <= 10 ? 'nit' : 'important' }));
  const dir = repo({}, { 'server/orders.ts': "router.get('/orders/:id', load);\n" });
  plugin(dir, items);
  const { json } = withHead(dir);
  const areas = json.areas.filter(({ name }) => name.startsWith('TypeScript — server/'));
  assert.deepEqual(areas.map(({ name }) => name), ['TypeScript — server/']);
  assert.equal(own(areas[0].items).length, 22);
});

test('a stack entry whose items.json cannot be read or parsed is skipped, and the others still load', () => {
  const dir = repo({}, { 'docs/shipping.md': 'Shipping is free from 50 euros.\n' });
  const root = plugin(dir, [item('shop.one', { paths: ['docs/**'] })]);
  writeFileSync(join(root, 'checklist/items.json'), '{ not json');
  const result = withHead(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /mochi-shop: .*items\.json cannot be read/);
  const ids = result.json.areas[0].items.map(({ id }) => id);
  assert.ok(ids.includes('docs.claim-false'), 'the core items still load');
  assert.ok(!ids.includes('shop.one'));
});

// ---------- --audit: refactor's audit of an area as it stands

// An area committed on main: an audit has no change.
const committed = (files) => {
  const dir = tempDir('select-reviewers-audit-');
  sh(dir, 'git init -q -b main && git config user.email shop@example.com && git config user.name Shop');
  write(dir, { 'README.md': '# Shop\n', ...files });
  sh(dir, 'git add -A && git commit -q -m base');
  return dir;
};
const audit = (dir, paths, args = []) => {
  const result = spawnSync(process.execPath, [SCRIPT, '--audit', ...paths, ...args], { cwd: dir, encoding: 'utf8', env: ENV });
  return { ...result, json: result.status === 0 ? JSON.parse(result.stdout) : undefined };
};
const HINTS = new Map(JSON.parse(readFileSync(fileURLToPath(new URL('../plugins/mochi/checklist/items.json', import.meta.url)), 'utf8')).items.map(({ id, hint }) => [id, hint]));

test('--audit reads the tracked files as they stand, keeps the area whole, and gives only the audit items in ceil(n/12) groups', () => {
  const files = Object.fromEntries(Array.from({ length: 20 }, (_, n) => [`src/checkout/handler${n}.ts`, `export const total${n} = (amount) => amount;\n`]));
  const dir = committed({ ...files, 'src/checkout/legacy.ts': 'const legacyRate = 0.95;\n', 'src/other/skip.ts': 'export const x = 1;\n' });
  const items = [];
  for (let n = 1; n <= 26; n++) items.push(item(`shop.a${String(n).padStart(2, '0')}`, { always: true }, { for: ['audit'] }));
  items.push(item('shop.nit', { always: true }, { for: ['audit'], hint: 'nit' }));
  items.push(item('shop.review-only', { always: true }));
  items.push(item('shop.old-line', { added: ['^const legacyRate'] }, { for: ['audit'] }));
  plugin(dir, items);
  for (const [id, entry] of items.map((entry) => [entry.id, entry])) HINTS.set(id, entry.hint);
  const { json, stderr, status } = audit(dir, ['src/checkout']);
  assert.equal(status, 0, stderr);
  assert.equal(json.depth, 'standard');
  assert.deepEqual(json.audit, ['src/checkout']);
  const parts = json.areas;
  for (const part of parts) {
    assert.match(part.name, /^TypeScript — src\/checkout/);
    assert.equal(part.files.length, 21, 'every part reviews the whole area');
    assert.ok(!part.files.includes('src/other/skip.ts'));
  }
  const ids = parts.flatMap((part) => part.items.map(({ id }) => id));
  assert.ok(ids.includes('shop.old-line'), 'a line that no change touched still triggers an item');
  assert.ok(!ids.includes('shop.review-only'), 'an item only for the review finder is not in an audit');
  const important = ids.filter((id) => HINTS.get(id) === 'important').length;
  assert.equal(parts.length, Math.ceil(important / 12));
  for (const part of parts) assert.ok(part.items.filter(({ id }) => HINTS.get(id) === 'important').length <= 12, part.name);
  assert.deepEqual(parts.map((part) => part.items.some(({ id }) => id === 'shop.nit')), parts.map((_, at) => at === 0), 'the nits go with the first group');
  assert.equal(json.agents.planned, parts.reduce((sum, part) => sum + part.roles.length, 0));
});

test('--audit with a base, a head or a depth is refused', () => {
  const dir = committed({ 'src/a.ts': 'export const a = 1;\n' });
  for (const extra of [['--base', 'main'], ['--head', 'HEAD'], ['--depth', 'deep']]) {
    const result = audit(dir, ['src'], extra);
    assert.equal(result.status, 2, extra.join(' '));
    assert.match(result.stderr, /--audit takes no --base, --head or --depth/);
  }
  assert.equal(audit(dir, ['src']).status, 0, 'the twin: without them it runs');
});

test('--spec adds one finder for the whole change to the count, on the models tier; without it the output has no spec', () => {
  const dir = repo({}, { 'src/export.ts': lines(100, 'export const row =') });
  const { spec: none, ...plain } = withHead(dir).json;
  const { spec, ...withSpec } = withHead(dir, ['--spec']).json;
  assert.equal(none, undefined);
  assert.equal(spec.role, 'finder');
  assert.ok(spec.model && spec.effort);
  assert.deepEqual(withSpec, { ...plain, agents: { ...plain.agents, planned: plain.agents.planned + 1 } });
  const deep = (tier) => withHead(dir, ['--spec', '--depth', 'deep', '--models', tier]).json.spec.model;
  assert.notEqual(deep('cheap'), deep('balanced'));
});

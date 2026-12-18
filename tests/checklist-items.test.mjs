// The checklist items of every plugin: their fields, their bodies, and
// what their triggers match on a diff.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENV, sh, tempDir } from './eval-fixture.mjs';

const PLUGINS = fileURLToPath(new URL('../plugins/', import.meta.url));
const SCRIPT = join(PLUGINS, 'mochi/skills/review/scripts/select-reviewers.mjs');
const OWNERS = ['mochi', 'mochi-react', 'mochi-python'];
const load = (plugin) => JSON.parse(readFileSync(join(PLUGINS, plugin, 'checklist/items.json'), 'utf8'));
const ALL = OWNERS.flatMap((plugin) => load(plugin).items.map((item) => ({ ...item, plugin })));
// The agent names of today and of the retired agents: no body names one.
const PERSONAS = /\b(reviewer|despondent|abject|exuberant|penitent|carillon|tragic|solitude|guilty|spark|harken|ebullient|prism)\b/i;

test('each item has its fields, a sorted unique id, and a body with the four parts', () => {
  for (const plugin of OWNERS) {
    const { format, items } = load(plugin);
    assert.equal(format, 1, plugin);
    const ids = items.map(({ id }) => id);
    assert.deepEqual(ids, [...ids].sort(), `${plugin}: ids are sorted`);
    assert.equal(new Set(ids).size, ids.length, `${plugin}: ids are unique`);
    for (const item of items) {
      const where = `${plugin}/${item.id}`;
      assert.match(item.id, /^[a-z0-9]+\.[a-z0-9-]+$/, where);
      assert.equal(item.domain, item.id.split('.')[0], where);
      assert.ok(item.for.length && item.for.every((reader) => ['finder', 'security', 'audit'].includes(reader)), where);
      assert.ok(['important', 'nit'].includes(item.hint), where);
      const file = join(PLUGINS, plugin, 'checklist', item.body);
      assert.ok(existsSync(file), `${where}: ${item.body}`);
      const body = readFileSync(file, 'utf8');
      assert.equal(body.split('\n')[0], `# ${item.title}`, where);
      for (const part of ['**Check:**', '**Evidence:**', '**Important when:**', '**Why:**']) assert.ok(body.includes(part), `${where}: ${part}`);
      assert.doesNotMatch(body, PERSONAS, `${where}: names a persona`);
    }
  }
});

test('each trigger compiles, has a diff signal besides its stack, and uses no brace glob', () => {
  for (const item of ALL) {
    const { trigger, id, plugin } = item;
    const signals = ['paths', 'added', 'removed', 'surfaces'].filter((key) => trigger[key]?.length);
    assert.ok(signals.length || trigger.always === true, `${plugin}/${id}: a trigger with only a stack matches every area of the stack`);
    for (const pattern of [...(trigger.added ?? []), ...(trigger.removed ?? [])]) assert.doesNotThrow(() => new RegExp(pattern), `${plugin}/${id}: ${pattern}`);
    for (const glob of trigger.paths ?? []) assert.doesNotMatch(glob, /[{}]/, `${plugin}/${id}: ${glob}`);
    if (plugin !== 'mochi') assert.ok(trigger.stack, `${plugin}/${id}: a stack item names its stack`);
  }
});

test('each replaces names an item that exists, in another plugin or this one', () => {
  const ids = new Set(ALL.map(({ id }) => id));
  const links = ALL.flatMap((item) => [].concat(item.replaces ?? []).map((target) => [item.id, target]));
  assert.ok(links.length >= 4, 'the Fluent a11y items and data.fan-out replace a generic item');
  for (const [id, target] of links) assert.ok(ids.has(target), `${id} replaces ${target}, which does not exist`);
});

// A repository with `change` committed on a branch, as select-reviewers reads it.
const repo = (base, change, setup = () => {}) => {
  const dir = tempDir('checklist-');
  sh(dir, 'git init -q -b main && git config user.email shop@example.com && git config user.name Shop');
  const write = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };
  write({ 'README.md': '# Shop\n', ...base });
  sh(dir, 'git add -A && git commit -q -m base && git switch -q -c feat/x');
  setup(dir);
  write(change);
  sh(dir, 'git add -A && git commit -q -m change');
  return dir;
};
const register = async (dir, plugin) => {
  const { register: write } = await import(join(PLUGINS, plugin, 'scripts/register.mjs'));
  write(dir, join(PLUGINS, plugin));
};
const itemsOf = (dir) => {
  const result = spawnSync(process.execPath, [SCRIPT, '--base', 'main', '--head', 'HEAD', '--ceiling', 'deep', '--agents', '40'], { cwd: dir, encoding: 'utf8', env: ENV });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).areas.flatMap((area) => area.items.map(({ id }) => id));
};

test('a query in server/db/ gets the data items, and the fan-out item replaces n+1', () => {
  const dir = repo({ 'server/db/orders.ts': 'export const one = 1;\n' }, { 'server/db/orders.ts': 'export const recent = (db) => db.query("SELECT id FROM orders WHERE customer_id = $1 ORDER BY created_at");\nfor (const o of orders) await db.find(o.id);\n' });
  const ids = itemsOf(dir);
  for (const id of ['data.index-use', 'data.fan-out']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('perf.n-plus-one'), 'replaced by data.fan-out');
});

test('a test whose assertion was removed gets tests.bent-test; a docs change gets none of the test items', () => {
  const bent = repo({ 'src/cart.test.ts': 'test("x", () => {\n  expect(total([1])).toBe(1);\n  expect(total([])).toBe(0);\n});\n' }, { 'src/cart.test.ts': 'test("x", () => {\n  expect(total([1])).toBe(1);\n});\n' });
  assert.ok(itemsOf(bent).includes('tests.bent-test'));
  const docs = repo({}, { 'docs/shipping.md': 'Shipping is free from 50 euros.\n' });
  const ids = itemsOf(docs);
  assert.ok(ids.includes('docs.claim-false'), 'the twin: a docs change gets the docs item');
  assert.ok(!ids.some((id) => id.startsWith('tests.')), ids.join(', '));
});

test('with mochi-react registered, an icon-only Fluent Button gets a11y.fluent-name and not a11y.name', async () => {
  const dir = repo({ 'web/package.json': JSON.stringify({ dependencies: { react: '19', '@fluentui/react-components': '9' } }) }, { 'web/src/Toolbar.tsx': 'export const Toolbar = () => <Button icon={<Delete24Regular />} onClick={remove} />;\n' }, (top) => register(top, 'mochi-react'));
  await register(dir, 'mochi-react');
  const ids = itemsOf(dir);
  assert.ok(ids.includes('a11y.fluent-name'), ids.join(', '));
  assert.ok(!ids.includes('a11y.name'));
});

test('with mochi-python registered, a FastAPI route gets the api items', async () => {
  const dir = repo({ 'pyproject.toml': '[project]\nname = "shop"\ndependencies = ["fastapi"]\n' }, { 'app/routers/orders.py': 'from fastapi import APIRouter\nrouter = APIRouter()\n\n@router.get("/orders", status_code=200)\ndef list_orders(limit: int = 50):\n    return []\n' });
  await register(dir, 'mochi-python');
  const ids = itemsOf(dir);
  for (const id of ['api.breaking-change', 'api.pagination', 'api.status-and-errors']) assert.ok(ids.includes(id), `${id} in ${ids.join(', ')}`);
});

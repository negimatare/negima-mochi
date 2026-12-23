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
const plan = (dir, flags = []) => {
  const result = spawnSync(process.execPath, [SCRIPT, '--base', 'main', '--head', 'HEAD', ...flags], { cwd: dir, encoding: 'utf8', env: ENV });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};
const itemsOf = (dir) => plan(dir, ['--ceiling', 'deep', '--agents', '40']).areas.flatMap((area) => area.items.map(({ id }) => id));
const finders = (area) => area.roles.filter(({ role }) => role === 'finder').length;
const FLUENT_PACKAGE = { 'web/package.json': JSON.stringify({ dependencies: { react: '19', '@fluentui/react-components': '9' } }) };
const FASTAPI_PROJECT = { 'pyproject.toml': '[project]\nname = "shop"\ndependencies = ["fastapi"]\n' };
// A Fluent component with state, an effect, a dialog, an error bar, a loop
// and an icon button: it triggers most of the React items.
const panel = (n) => `import { helper } from '../shared/helper';
export function Panel${n}() {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!id) return; load(id); }, [id]);
  const total = useMemo(() => sum(rows), [rows]);
  for (const row of rows) ids.push(row.id);
  if (error) return <MessageBar intent="error">{error.message}</MessageBar>;
  return (
    <Dialog open={open}><DialogSurface>
      <Input value={name} onChange={(_, d) => setName(d.value)} />
      <Button appearance="primary" onClick={save}>Save</Button>
      <Tooltip content="Delete"><Button icon={<Delete24Regular />} /></Tooltip>
    </DialogSurface></Dialog>
  );
}
`;

test('a query in server/db/ gets the data items, and the fan-out item replaces n+1', () => {
  const dir = repo({ 'server/db/orders.ts': 'export const one = 1;\n' }, { 'server/db/orders.ts': 'export const recent = (db) => db.query("SELECT id FROM orders WHERE customer_id = $1 ORDER BY created_at");\nfor (const o of orders) await db.find(o.id);\n' });
  const ids = itemsOf(dir);
  for (const id of ['data.index-use', 'data.fan-out']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('perf.n-plus-one'), 'replaced by data.fan-out');
});

test('a test whose assertion was removed gets tests.bent-test; a docs change gets none of the test items', () => {
  const bent = repo({ 'src/cart.test.ts': 'test("x", () => {\n  expect(total([1])).toBe(1);\n  expect(total([])).toBe(0);\n});\n' }, { 'src/cart.test.ts': 'test("x", () => {\n  expect(total([1])).toBe(1);\n});\n' });
  assert.ok(itemsOf(bent).includes('tests.bent-test'));
  const docs = repo({}, { 'docs/shipping.md': 'Shipping is free if the order is over 50 euros.\nWe send an error email when a batch fails, to the primary contact.\n' });
  const ids = itemsOf(docs);
  assert.ok(ids.includes('docs.claim-false'), 'the twin: a docs change gets the docs item');
  assert.ok(!ids.some((id) => /^(tests|a11y|data)\./.test(id)), ids.join(', '));
});

test('a React component with an array filter and a primary button gets no data item', async () => {
  const dir = repo(FLUENT_PACKAGE, { 'web/src/OrderFilter.tsx': 'export const OrderFilter = ({ orders, params }) => {\n  const open = orders.filter((order) => order.open);\n  const first = open.find((order) => order.id === params.get("id"));\n  return <Button appearance="primary" onClick={() => pick(first)}>Pick</Button>;\n};\n' }, (top) => register(top, 'mochi-react'));
  await register(dir, 'mochi-react');
  const ids = itemsOf(dir);
  assert.ok(ids.includes('a11y.fluent-focus'), `the React items still come: ${ids.join(', ')}`);
  assert.ok(!ids.some((id) => id.startsWith('data.')), ids.join(', '));
});

test('a Python service with no markup gets no a11y item', () => {
  const dir = repo({}, { 'app/services/orders.py': 'class OrderError(Exception):\n    pass\n\n\ndef place(order: Order, required: bool) -> Order:\n    if not order.lines:\n        raise OrderError("an error: no lines")\n    return order\n' });
  const ids = itemsOf(dir);
  assert.ok(ids.includes('tests.unprotected-guard'), `the new branch still gets its item: ${ids.join(', ')}`);
  assert.ok(!ids.some((id) => id.startsWith('a11y.')), ids.join(', '));
});

test('twelve Fluent components fit one area within the default agent budget', async () => {
  const files = Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`web/src/Panel${n}.tsx`, panel(n)]));
  const dir = repo(FLUENT_PACKAGE, files, (top) => register(top, 'mochi-react'));
  await register(dir, 'mochi-react');
  const { agents, areas } = plan(dir);
  assert.equal(areas.length, 1, areas.map(({ name }) => name).join(', '));
  assert.equal(areas[0].files.length, 12);
  assert.ok(areas[0].items.some(({ id }) => id === 'a11y.fluent-name'), 'the area has the React items');
  assert.ok(agents.planned <= 12 && !agents.over, JSON.stringify(agents));
});

test('a small React change at quick depth gets one finder', async () => {
  const dir = repo(FLUENT_PACKAGE, { 'web/src/Panel0.tsx': panel(0) }, (top) => register(top, 'mochi-react'));
  await register(dir, 'mochi-react');
  const { depth, areas } = plan(dir);
  assert.equal(depth, 'quick');
  assert.deepEqual(areas.map(finders), [1]);
});

test('one FastAPI router file is one area with the api items, not split', async () => {
  const router = 'from fastapi import APIRouter, Depends, HTTPException\n\nrouter = APIRouter()\n\n\n@router.post("/orders/{order_id}/refunds", response_model=RefundOut, status_code=201)\nasync def create_refund(order_id: int, body: RefundIn, service: RefundService = Depends()):\n    try:\n        return await service.refund(order_id, body.amount)\n    except RefundError as error:\n        raise HTTPException(status_code=422, detail=str(error))\n\n\n@router.get("/orders/{order_id}/refunds", response_model=list[RefundOut])\nasync def list_refunds(order_id: int, limit: int = 50, cursor: str | None = None, service: RefundService = Depends()):\n    return await service.list(order_id, limit=limit, cursor=cursor)\n';
  const dir = repo(FASTAPI_PROJECT, { 'app/routers/refunds.py': router }, (top) => register(top, 'mochi-python'));
  await register(dir, 'mochi-python');
  const { areas } = plan(dir);
  assert.equal(areas.length, 1, areas.map(({ name }) => name).join(', '));
  const ids = areas[0].items.map(({ id }) => id);
  for (const id of ['api.idempotency', 'api.pagination', 'api.status-and-errors']) assert.ok(ids.includes(id), `${id} in ${ids.join(', ')}`);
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

test('an audit of a 20-file folder against the real items stays one area, in item groups within the default budget', () => {
  const handler = (n) => `// Handler ${n} of the checkout.
export const handle${n} = async (order, api) => {
  if (!order.lines.length) throw new Error('empty order');
  const totals = [];
  for (const line of order.lines) totals.push(line.price * line.quantity);
  const rates = await api.fetchRates(order.currency);
  return totals.reduce((sum, value) => sum + value, 0) * (rates[order.currency] ?? 1);
};
`;
  const files = Object.fromEntries(Array.from({ length: 20 }, (_, n) => [`src/checkout/handler${n}.ts`, handler(n)]));
  const dir = repo({}, files);
  const result = spawnSync(process.execPath, [SCRIPT, '--audit', 'src/checkout'], { cwd: dir, encoding: 'utf8', env: ENV });
  assert.equal(result.status, 0, result.stderr);
  const { areas, agents, depth } = JSON.parse(result.stdout);
  assert.equal(depth, 'standard');
  for (const part of areas) assert.equal(part.files.length, 20, part.name);
  const hint = new Map(ALL.map(({ id, hint }) => [id, hint]));
  const ids = areas.flatMap((part) => part.items.map(({ id }) => id));
  for (const id of ['code.duplication', 'code.shotgun-surgery', 'code.dead-code', 'tests.unprotected-guard']) assert.ok(ids.includes(id), `${id} in ${ids.join(', ')}`);
  assert.ok(!ids.some((id) => /^(a11y|data)\./.test(id)), `no markup or database here: ${ids.join(', ')}`);
  assert.equal(areas.length, Math.ceil(ids.filter((id) => hint.get(id) === 'important').length / 12));
  assert.ok(agents.planned <= agents.budget && !agents.over, JSON.stringify(agents));
  assert.equal(agents.planned, areas.reduce((sum, part) => sum + part.roles.length, 0));
});

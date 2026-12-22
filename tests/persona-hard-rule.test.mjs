// The hard rule of the persona packs: a name is for display only, so it
// never reaches a step folder. For each pack, role-step writes a request
// for every role in roles.json; no file of any step folder holds a name of
// any pack, while the label that role-step prints for an agent role does.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { repo } from './role-fixture.mjs';

const MOCHI = fileURLToPath(new URL('../plugins/mochi/', import.meta.url));
const STEP = join(MOCHI, 'scripts/role-step.mjs');
const ROLES = JSON.parse(readFileSync(join(MOCHI, 'roles.json'), 'utf8')).roles;
const PACK_IDS = readdirSync(join(MOCHI, 'personas'))
  .filter((name) => name.endsWith('.json') && !['pack.schema.json', 'reserved-roles.json'].includes(name))
  .map((name) => name.replace(/\.json$/, ''));
const PACKS = Object.fromEntries(PACK_IDS.map((id) => [id, JSON.parse(readFileSync(join(MOCHI, 'personas', `${id}.json`), 'utf8'))]));
const NAMES = [...new Set(Object.values(PACKS).flatMap((pack) => Object.values(pack.roles).map((role) => role.name)))];

// The params that each role's request needs; a role with none listed gets
// its roles.json inputs as text.
const PARAMS = {
  finder: { mode: 'review', area: { name: 'src', files: ['src/cart.ts'] }, standards: ['CLAUDE.md'] },
  'security-reviewer': { mode: 'review', area: { name: 'src', files: ['src/cart.ts'] }, standards: ['CLAUDE.md'], boundary: [] },
  verifier: { finding: 'R1-1', claim: { claim: 'the total skips the discount' } },
  'pr-writer': { template: 'pr-body.md' },
  committer: { scope: ['src/cart.ts'], why: 'a fix' },
  builder: { mode: 'slice', standards: ['CLAUDE.md'] },
  tidier: { scope: ['src/cart.ts'], standards: ['CLAUDE.md'] },
};
const paramsOf = (role) => PARAMS[role] ?? Object.fromEntries(ROLES[role].inputs.map((input) => [input, 'x']));

// A whole-word match, so that a short name inside another word is no hit.
const holds = (text, name) => new RegExp(`(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}\\p{N}]|$)`, 'u').test(text);

test('the packs have names to look for', () => {
  assert.deepEqual(PACK_IDS.sort(), ['halo', 'sao-alicization', 'sekiro']);
  assert.ok(NAMES.length >= 40, `${NAMES.length} names`);
});

for (const id of PACK_IDS)
  test(`no name of any pack reaches a step folder under ${id}`, () => {
    const dir = repo('persona-rule-');
    const home = mkdtempSync(join(tmpdir(), 'persona-home-'));
    for (const role of Object.keys(ROLES)) {
      const agent = Boolean(ROLES[role]['runs-as'].agent);
      const run = spawnSync(
        process.execPath,
        [STEP, role, '--run', 'r1', '--head', 'abc1234', '--base', 'main', '--repo', dir, ...(agent ? ['--model', 'sonnet/high'] : []), '--stdin'],
        { env: { PATH: process.env.PATH, HOME: home, MOCHI_PERSONA_PACK: id }, input: JSON.stringify({ params: paramsOf(role) }), encoding: 'utf8' },
      );
      assert.equal(run.status, 0, `${role}: ${run.stderr}`);
      const [folder, label, ...rest] = run.stdout.trim().split('\n');
      assert.deepEqual(rest, [], role);
      const files = readdirSync(folder);
      assert.ok(files.includes('request.json'), role);
      for (const file of files) {
        const text = readFileSync(join(folder, file), 'utf8');
        const leaked = NAMES.filter((name) => holds(text, name));
        assert.deepEqual(leaked, [], `${role}/${file}`);
      }
      if (agent) assert.equal(label, `label: ${PACKS[id].roles[role].name} · ${role} (sonnet/high)`, role);
      else assert.equal(label, undefined, `${role} is forked: no label`);
    }
  });

test('a broken persona setup never changes role-step\'s result', () => {
  const dir = repo('persona-rule-');
  const home = mkdtempSync(join(tmpdir(), 'persona-home-'));
  const run = spawnSync(process.execPath, [STEP, 'finder', '--run', 'r1', '--head', 'abc1234', '--base', 'main', '--repo', dir, '--model', 'sonnet/high', '--stdin'], {
    env: { PATH: process.env.PATH, HOME: home, MOCHI_PERSONA_PACK: 'no such pack!' },
    input: JSON.stringify({ params: PARAMS.finder }),
    encoding: 'utf8',
  });
  assert.equal(run.status, 0);
  const [folder, label] = run.stdout.trim().split('\n');
  assert.match(folder, /\/\.mochi\/runs\/r1\/01-finder$/);
  assert.equal(label, 'label: Ashina no Tengu · finder (sonnet/high)');
  assert.equal(run.stderr.trim().split('\n').length, 1);
});

test('a persona.mjs that throws leaves role-step\'s folder and exit as they are', () => {
  const kit = mkdtempSync(join(tmpdir(), 'persona-kit-'));
  cpSync(MOCHI, kit, { recursive: true, filter: (from) => !from.includes('/evals') });
  writeFileSync(join(kit, 'scripts/persona.mjs'), "throw new Error('the pack code broke');\n");
  const dir = repo('persona-rule-');
  const run = spawnSync(process.execPath, [join(kit, 'scripts/role-step.mjs'), 'finder', '--run', 'r1', '--head', 'abc1234', '--base', 'main', '--repo', dir, '--model', 'sonnet/high', '--stdin'], {
    env: { PATH: process.env.PATH, HOME: kit },
    input: JSON.stringify({ params: PARAMS.finder }),
    encoding: 'utf8',
  });
  assert.equal(run.status, 0);
  assert.deepEqual(run.stdout.trim().split('\n').slice(1), ['label: finder (sonnet/high)']);
  assert.match(run.stdout, /\/\.mochi\/runs\/r1\/01-finder\n/);
  assert.equal(run.stderr, 'role-step: no persona name (the pack code broke).\n');
});

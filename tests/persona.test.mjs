import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chosenPack, envLine, personas, resolvePack, userPacks } from '../plugins/mochi/scripts/persona.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/scripts/persona.mjs', import.meta.url));

// A home with no packs of its own, so that the developer's packs never count.
const home = () => mkdtempSync(join(tmpdir(), 'persona-home-'));
const userPack = (dir, id, content) => {
  mkdirSync(userPacks(dir), { recursive: true });
  writeFileSync(join(userPacks(dir), `${id}.json`), typeof content === 'string' ? content : JSON.stringify(content));
};
const run = (args, env = {}) => {
  const base = { PATH: process.env.PATH, HOME: env.HOME ?? home() };
  return spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...base, ...env }, encoding: 'utf8' });
};
const quiet = (dir = home()) => {
  const warnings = [];
  return { home: dir, warn: (line) => warnings.push(line), warnings };
};

test('the default pack gives the name, the role, the model and the detail', () => {
  const result = run(['label', 'finder', '--model', 'sonnet/high', 'Ruby', 'app/']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'Ashina no Tengu · finder (sonnet/high) — Ruby app/\n');
  assert.equal(result.stderr, '');
  assert.equal(run(['label', 'bar-raiser', 'challenge the plan']).stdout, 'Maboroshi Ochō · bar-raiser — challenge the plan\n');
  assert.equal(run(['name', 'verifier']).stdout, 'Shinazu Hanbei\n');
});

test('a role that the pack leaves out shows its role ID', () => {
  const shown = personas({ env: {}, ...quiet() });
  assert.equal(shown.name('quick-reviewer'), 'quick-reviewer');
  assert.equal(shown.label('quick-reviewer', { model: 'sonnet/low' }), 'quick-reviewer (sonnet/low)');
  assert.equal(shown.label('tidier'), 'Ema · tidier');
});

test('the pack none shows bare role IDs', () => {
  const result = run(['label', 'finder', '--model', 'sonnet/high'], { MOCHI_PERSONA_PACK: 'none' });
  assert.equal(result.stdout, 'finder (sonnet/high)\n');
  assert.equal(run(['name', 'finder'], { MOCHI_PERSONA_PACK: 'none' }).stdout, 'finder\n');
});

test('the session pack comes before the hook option, and an unfilled option is the default', () => {
  assert.equal(chosenPack({ MOCHI_PERSONA_PACK: 'halo', CLAUDE_PLUGIN_OPTION_PERSONA_PACK: 'none' }), 'halo');
  assert.equal(chosenPack({ CLAUDE_PLUGIN_OPTION_PERSONA_PACK: 'sao-alicization' }), 'sao-alicization');
  for (const raw of [undefined, '', '  ', '${user_config.persona_pack}']) assert.equal(chosenPack({ MOCHI_PERSONA_PACK: raw }), 'sekiro', String(raw));
  assert.equal(run(['name', 'finder'], { CLAUDE_PLUGIN_OPTION_PERSONA_PACK: 'halo' }).stdout, '117649 Despondent Pyre\n');
});

test('a user pack comes before the bundled one, and its missing roles show their IDs', () => {
  const dir = home();
  userPack(dir, 'halo', { format: 1, id: 'halo', title: 'My Halo', credit: '', roles: { finder: { name: 'Spark' } } });
  const result = run(['label', 'finder', '--model', 'sonnet/high'], { HOME: dir, MOCHI_PERSONA_PACK: 'halo' });
  assert.equal(result.stdout, 'Spark · finder (sonnet/high)\n');
  assert.equal(result.stderr, '');
  assert.equal(run(['name', 'verifier'], { HOME: dir, MOCHI_PERSONA_PACK: 'halo' }).stdout, 'verifier\n');
  userPack(dir, 'izakaya', { format: 1, id: 'izakaya', title: 'Izakaya', credit: '', roles: { builder: { name: 'Itamae' } } });
  assert.equal(run(['name', 'builder'], { HOME: dir, MOCHI_PERSONA_PACK: 'izakaya' }).stdout, 'Itamae\n');
});

test('a broken user pack gives one warning and the bundled pack, and never fails', () => {
  const broken = {
    'not JSON': '{ "format": 1,',
    'format 2': JSON.stringify({ format: 2, id: 'halo', title: 'x', credit: '', roles: {} }),
    'another id': JSON.stringify({ format: 1, id: 'sekiro', title: 'x', credit: '', roles: {} }),
    'a control character': JSON.stringify({ format: 1, id: 'halo', title: 'x', credit: '', roles: { finder: { name: 'Bad\u001b[31m' } } }),
  };
  for (const [why, content] of Object.entries(broken)) {
    const dir = home();
    userPack(dir, 'halo', content);
    const result = run(['name', 'finder'], { HOME: dir, MOCHI_PERSONA_PACK: 'halo' });
    assert.equal(result.status, 0, why);
    assert.equal(result.stdout, '117649 Despondent Pyre\n', why);
    assert.equal(result.stderr.trim().split('\n').length, 1, why);
    assert.match(result.stderr, /^persona: .*halo\.json is ignored/, why);
  }
});

test('a user pack that is a folder gives a warning, not a failure', () => {
  const dir = home();
  mkdirSync(join(userPacks(dir), 'halo.json'), { recursive: true });
  const result = run(['label', 'finder'], { HOME: dir, MOCHI_PERSONA_PACK: 'halo' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '117649 Despondent Pyre · finder\n');
  assert.match(result.stderr, /^persona: .*halo\.json is ignored \(cannot be read \(EISDIR\)\)\.\n$/);
});

test('an unknown pack, or a value that is no ID, gives the default pack with one warning', () => {
  const unknown = run(['name', 'finder'], { MOCHI_PERSONA_PACK: 'nope' });
  assert.equal(unknown.stdout, 'Ashina no Tengu\n');
  assert.equal(unknown.stderr, 'persona: no persona pack "nope"; the sekiro pack shows.\n');
  // No user-pack path is built from a value that is no ID.
  const dir = home();
  mkdirSync(join(dir, '.config/negimatare'), { recursive: true });
  userPack(dir, 'halo', '{}');
  const outside = run(['name', 'finder'], { HOME: dir, MOCHI_PERSONA_PACK: '../personas/halo' });
  assert.equal(outside.stdout, 'Ashina no Tengu\n');
  assert.equal(outside.stderr, 'persona: "../personas/halo" is no pack ID; the sekiro pack shows.\n');
});

test('no bundled pack gives role IDs with one warning', () => {
  const options = quiet();
  assert.equal(resolvePack('sekiro', { ...options, bundled: home() }), null);
  assert.equal(options.warnings.length, 1);
  assert.match(options.warnings[0], /role IDs show/);
});

test('the hook writes the pack ID on a line of its own, and nothing for a value that is no ID', () => {
  assert.equal(envLine('halo'), '\nexport MOCHI_PERSONA_PACK=halo\n');
  assert.equal(envLine(undefined), '\nexport MOCHI_PERSONA_PACK=sekiro\n');
  assert.equal(envLine('${user_config.persona_pack}'), '\nexport MOCHI_PERSONA_PACK=sekiro\n');
  for (const raw of ['$(touch x)', 'halo\nexport X=1', 'halo;rm', "'halo'", 'HALO']) assert.equal(envLine(raw), null, raw);
  const dir = home();
  const file = join(dir, 'env.sh');
  writeFileSync(file, 'export OTHER=1');
  const result = run(['env'], { CLAUDE_ENV_FILE: file, CLAUDE_PLUGIN_OPTION_PERSONA_PACK: 'halo' });
  assert.deepEqual([result.status, result.stdout], [0, '']);
  assert.equal(readFileSync(file, 'utf8'), 'export OTHER=1\nexport MOCHI_PERSONA_PACK=halo\n');
  const bad = run(['env'], { CLAUDE_ENV_FILE: file, CLAUDE_PLUGIN_OPTION_PERSONA_PACK: '$(touch x)' });
  assert.deepEqual([bad.status, bad.stdout], [0, '']);
  assert.match(bad.stderr, /no pack ID/);
  assert.equal(readFileSync(file, 'utf8'), 'export OTHER=1\nexport MOCHI_PERSONA_PACK=halo\n');
  const none = run(['env'], { CLAUDE_PLUGIN_OPTION_PERSONA_PACK: 'halo' });
  assert.deepEqual([none.status, none.stdout, none.stderr], [0, '', '']);
  const unwritable = run(['env'], { CLAUDE_ENV_FILE: join(dir, 'missing', 'env.sh') });
  assert.equal(unwritable.status, 0);
  assert.match(unwritable.stderr, /^persona: /);
  assert.equal(existsSync(join(dir, 'missing')), false);
});

test('wrong arguments exit 2', () => {
  assert.equal(run([]).status, 2);
  assert.equal(run(['label']).status, 2);
  assert.equal(run(['label', 'finder', '--model']).status, 2);
});

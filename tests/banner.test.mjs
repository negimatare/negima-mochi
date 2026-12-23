import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { columnsOf, drawBanner, faceOf, kitRoles, pickPersona } from '../plugins/mochi/scripts/banner.mjs';
import { resolvePack } from '../plugins/mochi/scripts/persona.mjs';

const BANNER = fileURLToPath(new URL('../plugins/mochi/scripts/banner.mjs', import.meta.url));
const FETCH_STUB = new URL('./fetch-stub.mjs', import.meta.url).href;
const PATIENT_GIT = new URL('./patient-git.mjs', import.meta.url).href;
const CACHE = 'negima-mochi-latest-release.json';

// A temp plugin root at 1.2.0, project, config, data and home folder, so that
// no test reads the machine's own state. A test that sets no STUB_TAG seeds a
// fresh cache, so it makes no request.
const setUp = ({ cache, installed } = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'banner-test-'));
  const dirs = Object.fromEntries(['plugin', 'project', 'config', 'data', 'home'].map((name) => [name, join(root, name)]));
  Object.values(dirs).forEach((dir) => mkdirSync(dir));
  mkdirSync(join(dirs.plugin, '.claude-plugin'));
  writeFileSync(join(dirs.plugin, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '1.2.0' }));
  if (cache) writeFileSync(join(dirs.data, CACHE), JSON.stringify(cache));
  if (installed) {
    mkdirSync(join(dirs.config, 'plugins'));
    writeFileSync(join(dirs.config, 'plugins', 'installed_plugins.json'), JSON.stringify(installed(dirs)));
  }
  return dirs;
};

const run = (dirs, { env = {}, source = 'startup', cwd = dirs.project, stubs = [FETCH_STUB, PATIENT_GIT] } = {}) => {
  const result = spawnSync(process.execPath, [...stubs.flatMap((stub) => ['--import', stub]), BANNER], {
    input: JSON.stringify({ source, cwd }),
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      HOME: dirs.home,
      NO_COLOR: '1',
      CLAUDE_PLUGIN_ROOT: dirs.plugin,
      CLAUDE_PROJECT_DIR: dirs.project,
      CLAUDE_CONFIG_DIR: dirs.config,
      CLAUDE_PLUGIN_DATA: dirs.data,
      ...env,
    },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout && JSON.parse(result.stdout).systemMessage;
};

const versionsOf = (message) => message.match(/╭─.*─ (Mochi 1\.2\.0.*?) ─╮/)?.[1];
const updateOf = (message) => message.match(/╰─+(?: ↑ (\S+) is out )?─╯/)?.[1] ?? 'none';
const fresh = (version) => ({ checkedAt: Date.now(), version });
const readCache = (dirs) => JSON.parse(readFileSync(join(dirs.data, CACHE), 'utf8'));

test('a newer release shows in the bottom border, by number and not by text', () => {
  assert.equal(updateOf(run(setUp({ cache: fresh('1.10.0') }))), '1.10.0');
});

test('the same, an older or an unknown release leaves the bottom border plain', () => {
  for (const cache of [fresh('1.2.0'), fresh('1.1.9'), { checkedAt: Date.now() }]) {
    const message = run(setUp({ cache }));
    assert.match(message, /\n╰─{73}╯\n/, JSON.stringify(cache));
    assert.equal(versionsOf(message), 'Mochi 1.2.0');
  }
});

test('MOCHI_UPDATE_CHECK=0 stops the check', () => {
  const message = run(setUp({ cache: fresh('9.0.0') }), { env: { MOCHI_UPDATE_CHECK: '0' } });
  assert.match(message, /\n╰─{73}╯\n/);
});

test('a stale cache gets the tag of the latest release, without its v', () => {
  const dirs = setUp({ cache: { checkedAt: 0, version: '1.2.0' } });
  assert.equal(updateOf(run(dirs, { env: { STUB_TAG: 'v1.3.0' } })), '1.3.0');
  assert.equal(readCache(dirs).version, '1.3.0');
  assert.ok(Date.now() - Date.parse(readCache(dirs).publishedAt) < 60_000);
});

test('a cache time in the future does not stop the check', () => {
  const dirs = setUp({ cache: { checkedAt: Date.now() + 86_400_000, version: '1.2.0' } });
  assert.equal(updateOf(run(dirs, { env: { STUB_TAG: 'v1.3.0' } })), '1.3.0');
});

test('a failed request keeps the last version and is cached', () => {
  const dirs = setUp({ cache: { checkedAt: 0, version: '1.3.0' } });
  assert.equal(updateOf(run(dirs, { env: { STUB_TAG: 'offline' } })), '1.3.0');
  const cache = readCache(dirs);
  assert.equal(cache.version, '1.3.0');
  assert.ok(Date.now() - cache.checkedAt < 60_000);
});

test('a stack plugin shows only when it is installed for this project', () => {
  const dirs = setUp({
    cache: fresh('1.2.0'),
    installed: ({ plugin, project }) => ({
      version: 2,
      plugins: {
        'mochi@m': [{ scope: 'user', installPath: plugin, version: '1.2.0' }],
        'mochi-react@m': [{ scope: 'project', projectPath: '/elsewhere', version: '1.2.0' }],
        'mochi-python@m': [
          { scope: 'user', version: '1.0.0' },
          { scope: 'local', projectPath: project, version: '1.2.0' },
        ],
      },
    }),
  });
  assert.equal(versionsOf(run(dirs)), 'Mochi 1.2.0 · Python 1.2.0');
});

test('a stack plugin older than the release shows the update', () => {
  const dirs = setUp({
    cache: fresh('1.2.0'),
    installed: ({ plugin }) => ({
      version: 2,
      plugins: {
        'mochi@m': [{ scope: 'user', installPath: plugin, version: '1.2.0' }],
        'mochi-react@m': [{ scope: 'user', version: '1.1.0' }],
      },
    }),
  });
  const message = run(dirs);
  assert.equal(versionsOf(message), 'Mochi 1.2.0 · React 1.1.0');
  assert.equal(updateOf(message), '1.2.0');
});

// A directory marketplace runs each plugin from its source folder, so no
// installPath is the plugin root, and the source has the version that runs.
// The marketplace path is in the other Unicode form, as macOS can give it.
test('a directory marketplace shows the stack plugins from their source folders', () => {
  const dirs = setUp({
    cache: fresh('1.2.0'),
    installed: ({ project }) => ({
      version: 2,
      plugins: {
        'mochi@m': [{ scope: 'local', projectPath: project, installPath: '/cache/mochi/1.1.0', version: '1.1.0' }],
        'mochi-react@m': [{ scope: 'local', projectPath: project, version: '1.1.0' }],
        'mochi-python@m': [{ scope: 'local', projectPath: '/elsewhere', version: '1.1.0' }],
      },
    }),
  });
  const source = join(dirs.plugin, '..', 'ぎ'); // ぎ, one code point
  for (const name of ['mochi', 'mochi-react', 'mochi-python']) {
    mkdirSync(join(source, name, '.claude-plugin'), { recursive: true });
    writeFileSync(join(source, name, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '1.2.0' }));
  }
  const location = source.normalize('NFD');
  writeFileSync(
    join(dirs.config, 'plugins', 'known_marketplaces.json'),
    JSON.stringify({ m: { source: { source: 'directory', path: location }, installLocation: location } }),
  );
  const message = run(dirs, { env: { CLAUDE_PLUGIN_ROOT: join(source, 'mochi') } });
  assert.equal(versionsOf(message), 'Mochi 1.2.0 · React 1.2.0');
});

test('an installed_plugins.json of version 1 still shows the banner', () => {
  const dirs = setUp({
    cache: fresh('1.2.0'),
    installed: ({ plugin }) => ({ version: 1, plugins: { 'mochi@m': { installPath: plugin, version: '1.2.0' } } }),
  });
  assert.equal(versionsOf(run(dirs)), 'Mochi 1.2.0');
});

test('a session after /clear shows the banner, and a resumed or compacted one does not', () => {
  const dirs = setUp({ cache: fresh('1.2.0') });
  assert.equal(versionsOf(run(dirs, { source: 'clear' })), 'Mochi 1.2.0');
  assert.equal(run(dirs, { source: 'resume' }), '');
  assert.equal(run(dirs, { source: 'compact' }), '');
});

const PACKS = ['sekiro', 'halo', 'sao-alicization'];
const draw = (options) => drawBanner({ persona: null, versions: 'Mochi 1.2.0', update: null, plain: true, ...options });
const NAMELESS = { role: 'finder', name: 'Itamae' };

test('each boxed line is 75 columns wide, for each role that the kit has in each shipped pack', () => {
  const roles = kitRoles();
  assert.ok(roles.includes('bar-raiser') && roles.includes('finder'), roles.join());
  for (const id of PACKS) {
    const pack = resolvePack(id, { home: '/nowhere' });
    roles.forEach((role, index) => {
      const persona = pickPersona(pack, roles, index / roles.length);
      const lines = draw({ persona, versions: 'Mochi 1.2.0 · React 1.2.0 · Python 1.2.0', update: '1.3.0' });
      assert.equal(lines.length, 9);
      assert.deepEqual([...new Set(lines.map(columnsOf))], [75], `${id}: ${role}`);
      assert.ok(lines.some((line) => line.includes(`${pack.roles[role].name} · ${role} `)), `${id}: ${role}`);
      assert.ok(lines.some((line) => line.includes(`“${pack.roles[role].tagline}”`)), `${id}: ${role}`);
    });
  }
});

test('the title has spaces when the versions leave room, else none, and then the versions end in …', () => {
  const border = (versions) => draw({ persona: NAMELESS, versions })[0].replace(/[\u{1d63c}-\u{1d655}]/gu, (letter) => letter.normalize('NFKC'));
  const cases = [
    ['Mochi 1.2.0 · React 1.2.0 · Python 1.2.0', /^╭─ N E G I M A   M O C H I ─{4} Mochi 1\.2\.0 · React 1\.2\.0 · Python 1\.2\.0 ─╮$/],
    ['Mochi 1.10.10 · React 1.10.10 · Python 1.10.10', /^╭─ NEGIMA MOCHI ─+ Mochi 1\.10\.10 · React 1\.10\.10 · Python 1\.10\.10 ─╮$/],
    ['Mochi 1.10.0-beta.1 · React 1.10.0-beta.1 · Python 1.10.0-beta.1', /^╭─ NEGIMA MOCHI ─ Mochi 1\.10\.0-beta\.1 · React .*… ─╮$/],
  ];
  for (const [versions, expected] of cases) {
    assert.match(border(versions), expected);
    assert.deepEqual([...new Set(draw({ persona: NAMELESS, versions }).map(columnsOf))], [75], versions);
  }
});

test('text that is too long or has control characters keeps the box whole', () => {
  const lines = draw({ persona: { role: 'security-reviewer', name: '板前'.repeat(15), tagline: `\u001b[31m${'x'.repeat(60)}` }, update: '9'.repeat(90), versions: 'v'.repeat(90) });
  assert.deepEqual([...new Set(lines.map(columnsOf))], [75]);
  assert.ok(lines.some((line) => /板前…  ?· security-reviewer|板… · security-reviewer/.test(line)), lines.join('\n'));
  assert.ok(lines.some((line) => /“\[31mx+…/.test(line)), lines.join('\n'));
});

test('the status lines go under the persona, or alone, and a long Japanese branch ends in …', () => {
  const status = ['Branch feat/' + '返品'.repeat(20), 'Plan   store-returns, slice 2 of 3'];
  const both = draw({ persona: { ...NAMELESS, tagline: 'Welcome.' }, status });
  assert.deepEqual([...new Set(both.map(columnsOf))], [75]);
  assert.match(both.join('\n'), /Itamae · finder .*\n.*“Welcome\.” .*\n.* ─{50} .*\n.*Branch feat\/(返品)+返?… .*\n.*Plan   store-returns, slice 2 of 3 /);
  const alone = draw({ status: [status[1]] });
  assert.deepEqual([...new Set(alone.map(columnsOf))], [75]);
  assert.match(alone[4], /Plan   store-returns/);
  assert.doesNotMatch(alone.slice(1, -1).join(''), /─/);
});

test('an emoji takes 2 columns, a flag too, and a combining mark none', () => {
  const widths = { '✨-sparkle': 10, '⚡-fast': 7, '❌✅⭐': 6, '🍡': 2, '🇯🇵': 2, 'x̄-mean': 6, 'ก่อนที่จะ': 6 };
  for (const [name, width] of Object.entries(widths)) {
    const line = draw({ status: [`Branch ${name}`] }).find((text) => text.includes('Branch'));
    assert.ok(line.endsWith(` Branch ${name}${' '.repeat(50 - 'Branch '.length - width)}  │`), `${name}: ${line}`);
  }
});

test('the box shows from 80 columns and when no width is known; below 80 the same persona shows with no box', () => {
  for (const columns of [80, undefined]) assert.match(draw({ persona: NAMELESS, columns })[0], /^╭/, String(columns));
  const narrow = draw({ persona: NAMELESS, columns: 79 });
  assert.equal(narrow.length, 6);
  assert.match(narrow.join('\n'), /Mochi 1\.2\.0\n[^]*Itamae · finder/);
  assert.doesNotMatch(narrow.join('\n'), /[╭│╰]/);
});

test('the pack accent colours the name, and a pack with no accent and no tagline shows the name and the role only', () => {
  const accented = draw({ persona: { ...NAMELESS, accent: '#1296a5' }, plain: false }).join('\n');
  assert.ok(accented.includes('\u001b[1;38;2;18;150;165mItamae\u001b[0m'), JSON.stringify(accented));
  const bare = draw({ persona: NAMELESS, plain: false }).join('\n');
  assert.ok(bare.includes('\u001b[1mItamae\u001b[0m'), JSON.stringify(bare));
  assert.doesNotMatch(bare, /“/);
});

test('only a role that the kit has is picked, and a pack without one has no persona', () => {
  const pack = { roles: { scout: { name: 'Later' }, finder: { name: 'Itamae' } } };
  for (const random of [0, 0.5, 0.99]) assert.equal(pickPersona(pack, ['builder', 'finder'], random).name, 'Itamae');
  assert.equal(pickPersona({ roles: { scout: { name: 'Later' } } }, ['finder'], 0), null);
  assert.equal(pickPersona({ roles: {} }, ['finder'], 0), null);
  assert.equal(pickPersona(null, ['finder'], 0), null);
});

test('the session shows the pack of its option: a shipped one, none, or one of your own', () => {
  const dirs = setUp({ cache: fresh('1.2.0') });
  const packs = join(dirs.home, '.config/negimatare/personas');
  mkdirSync(packs, { recursive: true });
  writeFileSync(join(packs, 'izakaya.json'), JSON.stringify({ format: 1, id: 'izakaya', title: 'Izakaya', credit: '', roles: { builder: { name: 'Itamae' } } }));
  const shown = (pack, env) => run(dirs, { env: { CLAUDE_PLUGIN_OPTION_PERSONA_PACK: pack, ...env } });
  assert.match(shown('halo'), /[A-Z]\S* · [a-z-]+ +│\n│.*“.+”/);
  assert.match(shown('izakaya'), /Itamae · builder/);
  gitInit(dirs.project, 'feat/tea');
  const none = shown('none');
  assert.equal(versionsOf(none), 'Mochi 1.2.0');
  assert.match(none, /Branch feat\/tea/);
  assert.doesNotMatch(none, / · |“/);
  assert.match(shown('izakaya', { COLUMNS: '79' }), /Mochi 1\.2\.0\n[^╭]*Itamae · builder/);
});

const gitInit = (dir, branch) => {
  spawnSync('git', ['init', '-q', '-b', branch, dir]);
  spawnSync('git', ['-C', dir, '-c', 'user.name=shop', '-c', 'user.email=shop@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'base']);
};

test('a session in a worktree shows the branch of the worktree, not of the project folder', () => {
  const dirs = setUp({ cache: fresh('1.2.0') });
  const worktree = join(dirs.home, 'worktree');
  gitInit(dirs.project, 'main');
  gitInit(worktree, 'feat/tea');
  assert.match(run(dirs, { cwd: worktree }), /Branch feat\/tea /);
  assert.match(run(dirs, { cwd: null }), /Branch main /);
});

// The banner can stop the fake git before it starts, on a busy machine, so
// nothing here waits for what that git does.
test('a git that hangs is stopped, and the persona still shows', () => {
  const dirs = setUp({ cache: fresh('1.2.0') });
  writeFileSync(join(dirs.home, 'git'), '#!/bin/sh\nexec /bin/sleep 20\n', { mode: 0o755 });
  const env = { PATH: dirs.home };
  assert.equal(spawnSync('git', { env, timeout: 500 }).error?.code, 'ETIMEDOUT', 'the git on this PATH hangs');
  const start = Date.now();
  assert.match(run(dirs, { env, stubs: [FETCH_STUB] }), / · [a-z-]+ +│\n│.*“.+”/);
  assert.ok(Date.now() - start < 10_000, `${Date.now() - start} ms`);
});

test('NO_COLOR gives the same text with no colour code', () => {
  const options = { persona: { ...NAMELESS, accent: '#1296a5' }, status: ['Branch main'], update: '1.3.0' };
  assert.equal(draw({ ...options, plain: false }).join('\n').replace(/\u001b\[[\d;]*m/g, ''), draw(options).join('\n'));
  const dirs = setUp({ cache: fresh('1.3.0') });
  const plain = run(dirs);
  assert.equal(updateOf(plain), '1.3.0');
  assert.doesNotMatch(plain, /\u001b/);
  assert.match(run(dirs, { env: { NO_COLOR: undefined } }), /\u001b\[1;38;2;255;140;0m ↑ 1\.3\.0 is out /);
});

const at = (hour, minute = 0) => new Date(2026, 11, 22, hour, minute);

test('the face is sleepy at night, else happy on a release day or after an update, else a wink 1 time in 10', () => {
  const face = (now, options) => faceOf({ now, updated: false, random: 0.5, ...options });
  assert.deepEqual([at(0), at(4, 59), at(5), at(23, 59)].map((now) => face(now)), ['sleepy', 'sleepy', 'normal', 'normal']);
  assert.equal(face(at(9), { released: at(0, 1).toISOString() }), 'happy');
  assert.equal(face(at(9), { released: new Date(2026, 11, 21, 23, 59).toISOString() }), 'normal');
  assert.deepEqual([0.09, 0.1].map((random) => face(at(9), { random })), ['wink', 'normal']);
  assert.equal(face(at(3), { updated: true, random: 0 }), 'sleepy');
  assert.equal(face(at(9), { updated: true, random: 0 }), 'happy');
});

test('each face is drawn in its own way, and the box stays whole', () => {
  const faces = ['normal', 'happy', 'wink', 'sleepy'].map((face) => draw({ persona: NAMELESS, face }));
  for (const lines of faces) assert.deepEqual([...new Set(lines.map(columnsOf))], [75]);
  assert.equal(new Set(faces.map((lines) => lines.join('\n'))).size, 4);
  assert.match(faces[3][1], / z /);
});

// The [row, column] of each dot of the art, from its 16 Braille columns.
const dotsOf = (lines, from) => {
  const order = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [3, 0], [3, 1]];
  return lines.flatMap((line, row) =>
    [...line].slice(from, from + 16).flatMap((glyph, column) => {
      const bits = glyph === ' ' ? 0 : glyph.codePointAt(0) - 0x2800;
      return order.filter((_, bit) => bits & (1 << bit)).map(([y, x]) => `${row * 4 + y},${column * 2 + x}`);
    }),
  ).sort();
};

test('the box keeps half a line of space above and below the art, and draws it dot for dot as the narrow layout does', () => {
  for (const face of ['normal', 'happy', 'wink', 'sleepy']) {
    const narrow = dotsOf(draw({ persona: NAMELESS, face, columns: 79 }), 0);
    const boxed = dotsOf(draw({ persona: NAMELESS, face }).slice(1, -1), 3);
    assert.ok(narrow.length > 90, `${face}: ${narrow.length} dots`);
    assert.deepEqual(boxed, narrow.map((dot) => dot.replace(/^\d+/, (row) => Number(row) + 2)).sort(), face);
    const rows = boxed.map((dot) => Number(dot.split(',')[0]));
    assert.deepEqual([Math.min(...rows), Math.max(...rows)], [2, 25], 'of the 28 dot rows of 7 lines');
  }
});

// A time zone where it is noon now, so that the mochi is never asleep.
const ahead = 12 - new Date().getUTCHours();
const NOON = { TZ: `Etc/GMT${ahead < 0 ? '+' : '-'}${Math.abs(ahead)}` };
// The upper dots of the mouth: far apart in a grin.
const mouth = (dirs) => run(dirs, { env: NOON }).match(/⢂ {2}⡐|⡀⢀/)[0];

test('the banner is happy on the day of the release in the cache', () => {
  assert.equal(mouth(setUp({ cache: { ...fresh('1.2.0'), publishedAt: new Date().toISOString() } })), '⢂  ⡐');
  assert.equal(mouth(setUp({ cache: { ...fresh('1.2.0'), publishedAt: '2026-01-05T12:00:00Z' } })), '⡀⢀');
});

test('the version that ran is remembered, and only a newer one after it is an update', () => {
  const dirs = setUp({ cache: fresh('1.2.0') });
  const seen = join(dirs.data, 'negima-mochi-seen-version.json');
  assert.equal(mouth(dirs), '⡀⢀');
  writeFileSync(seen, JSON.stringify({ version: '1.1.0' }));
  assert.equal(mouth(dirs), '⢂  ⡐');
  assert.equal(mouth(dirs), '⡀⢀');
  writeFileSync(seen, '{ "version": 7 }');
  assert.equal(mouth(dirs), '⡀⢀');
  writeFileSync(seen, 'broken');
  assert.equal(mouth(dirs), '⡀⢀');
  assert.equal(JSON.parse(readFileSync(seen, 'utf8')).version, '1.2.0');
});

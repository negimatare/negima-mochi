// The SessionStart banner: the mochi with a persona of the session's pack, its
// tagline, where the work stands, and the versions of the installed mochi
// plugins. `systemMessage` reaches the person but not Claude's context, so the banner costs no tokens.
// A part that cannot be read is left out: the banner never stops a session.
import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chosenPack, resolvePack } from './persona.mjs';
import { workStatus } from './work-status.mjs';

const WIDTH = 75;
// Claude Code puts 5 columns before each line of a hook's message.
const BOX_NEEDS = WIDTH + 5;

// The mochi from the README banner, one letter per Braille dot: the outline
// (o) and the cheeks (p); `.` is empty. The face, as [row, column] dots, is
// drawn on top.
const MOCHI = `............oooooooo............
.........ooo........ooo.........
.......oo..............oo.......
.....oo..................oo.....
....o......................o....
...o........................o...
...o........................o...
..o..........................o..
.o............................o.
.o............................o.
.o............................o.
o..............................o
o..............................o
o..............................o
o.....pp................pp.....o
o..............................o
o..............................o
o..............................o
.o............................o.
.o............................o.
..o..........................o..
...oo......................oo...
.....oooo..............oooo.....
.........oooooooooooooo.........`.split('\n');
const EYES = {
  open: (x) => [[10, x], [10, x + 1], [11, x], [11, x + 1]],
  happy: (x) => [[10, x], [10, x + 1], [11, x - 1], [11, x + 2]],
  shut: (x) => [[11, x - 1], [11, x], [11, x + 1], [11, x + 2]],
};
const SMILE = [[13, 14], [13, 17], [14, 15], [14, 16]];
const GRIN = [[13, 13], [13, 18], [14, 14], [14, 15], [14, 16], [14, 17]];
const YAWN = [[13, 15], [13, 16], [14, 15], [14, 16]];
const FACES = {
  normal: [...EYES.open(10), ...EYES.open(20), ...SMILE],
  happy: [...EYES.happy(10), ...EYES.happy(20), ...GRIN],
  wink: [...EYES.open(10), ...EYES.shut(20), ...SMILE],
  sleepy: [...EYES.shut(10), ...EYES.shut(20), ...YAWN],
};
// The first that applies, by the local clock. released: the date of the
// latest release; updated: this is the first banner of a newer version.
export const faceOf = ({ now, released, updated, random }) => {
  if (now.getHours() < 5) return 'sleepy';
  if (updated || (released && new Date(released).toDateString() === now.toDateString())) return 'happy';
  return random < 0.1 ? 'wink' : 'normal';
};
// The empty dot rows above and below the art in the box: half a line each.
const BOX_PAD = 2;
const BROWN = '38;2;179;150;115';
const CHEEKS = '38;2;240;150;135';
const ORANGE = '38;2;255;140;0';

// The bit for each dot, by row and then column, in Unicode's Braille order.
const DOT_BITS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];
// Each character holds a block of 2 by 4 dots, and takes the colour of the
// strongest letter in it: the face in the terminal's own text colour, then
// the cheeks, then the outline.
const drawIcon = (face, paint, pad) => {
  const space = Array(pad).fill('.'.repeat(MOCHI[0].length));
  const dots = [...space, ...MOCHI, ...space].map((row) => [...row]);
  for (const [y, x] of FACES[face]) dots[y + pad][x] = 'e';
  return Array.from({ length: dots.length / 4 }, (_, row) =>
    Array.from({ length: dots[0].length / 2 }, (_, col) => {
      let bits = 0;
      const letters = new Set();
      DOT_BITS.forEach((pair, dy) =>
        pair.forEach((bit, dx) => {
          const letter = dots[row * 4 + dy][col * 2 + dx];
          if (letter !== '.') (bits |= bit), letters.add(letter);
        }),
      );
      if (!bits) return ' ';
      const glyph = String.fromCodePoint(0x2800 + bits);
      return letters.has('e') ? glyph : paint(letters.has('p') ? CHEEKS : BROWN, glyph);
    }).join(''),
  );
};

// A branch, a user's pack and a release tag are text that others wrote: no
// control or invisible character of it reaches the terminal.
const clean = (text) => String(text).normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '');
// Each of the two letters of a flag takes 1 column.
const WIDE = /(?![\u{1f1e6}-\u{1f1ff}])[\p{Emoji_Presentation}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
const MARK = /[\p{Mn}\p{Me}]/u;
export const columnsOf = (text) => [...text].reduce((sum, char) => sum + (MARK.test(char) ? 0 : WIDE.test(char) ? 2 : 1), 0);
const clip = (raw, max) => {
  const text = clean(raw);
  if (columnsOf(text) <= max) return text;
  const chars = [...text];
  while (columnsOf(chars.join('')) > max - 1) chars.pop();
  return `${chars.join('')}…`;
};

// A to Z become Mathematical Sans-Serif Bold Italic (U+1D63C onwards).
const boldItalic = (text) =>
  [...text].map((c) => (c >= 'A' && c <= 'Z' ? String.fromCodePoint(0x1d63c + c.charCodeAt(0) - 65) : c)).join('');
// With spaces, as a fallback font draws these letters unevenly without them.
const TITLE = boldItalic('N E G I M A   M O C H I');
const SHORT_TITLE = boldItalic('NEGIMA MOCHI');

// The banner's lines. persona: { role, name, tagline, accent } or null;
// status: the lines of workStatus, which only the box has room for; versions: "Mochi 1.x.y · React 1.x.y"; update: the newer release, or null;
// columns: the terminal's width, or undefined when nothing gives it.
export const drawBanner = ({ persona, status = [], versions, update, columns, plain, face = 'normal' }) => {
  // Each reset also drops the grey that Claude Code gives hook messages, so
  // the text sets its own colours, readable on dark and light themes alike.
  const paint = (code, text) => (plain || !text ? text : `\x1b[${code}m${text}\x1b[0m`);
  const narrow = columns < BOX_NEEDS;
  const snore = face === 'sleepy' ? [' z ', 'z  '] : [];
  const icon = drawIcon(face, paint, narrow ? 0 : BOX_PAD).map((art, i) => art + (snore[i] ? paint('2', snore[i]) : '   '));
  const iconWidth = MOCHI[0].length / 2 + 3;
  const inner = WIDTH - 6 - iconWidth;

  // Each cell is [colour code, text], so that a width never counts a code.
  const accent = persona?.accent ? `;38;2;${persona.accent.match(/\w\w/g).map((hex) => parseInt(hex, 16)).join(';')}` : '';
  const who = persona && [[`1${accent}`, clip(persona.name, inner - columnsOf(` · ${persona.role}`))], ['2', ` · ${persona.role}`]];
  const rows = [...(who ? [who] : []), ...(persona?.tagline ? [[['3', clip(`“${persona.tagline}”`, inner)]]] : [])];
  const show = (row) => row.map(([code, text]) => paint(code, text)).join('');

  if (narrow) {
    const right = [TITLE, paint('2', clean(versions)), '', ...rows.map(show)];
    return icon.map((art, i) => `${art}${right[i] ?? ''}`.trimEnd());
  }

  const edge = (left, head, code, tail, right) => {
    const start = head && ` ${head} `;
    const end = tail && ` ${clip(tail, WIDTH - 7 - columnsOf(start))} `;
    const line = '─'.repeat(WIDTH - 4 - columnsOf(start) - columnsOf(end));
    return `${paint(BROWN, `${left}─`)}${start}${paint(BROWN, line)}${paint(code, end)}${paint(BROWN, `─${right}`)}`;
  };
  if (rows.length && status.length) rows.push([[BROWN, '─'.repeat(inner)]]);
  rows.push(...status.map((line) => [['2', clip(line, inner)]]));
  // The border keeps two corners of 2 columns, a space on each side of both
  // texts, and one column of line between them.
  const title = columnsOf(TITLE) + columnsOf(clean(versions)) + 9 <= WIDTH ? TITLE : SHORT_TITLE;
  const top = Math.floor((icon.length - rows.length) / 2);
  const side = paint(BROWN, '│');
  return [
    edge('╭', title, '2', versions, '╮'),
    ...icon.map((art, i) => {
      const row = rows[i - top] ?? [];
      const used = row.reduce((sum, [, text]) => sum + columnsOf(text), 0);
      return `${side}  ${art}${show(row)}${' '.repeat(inner - used)}  ${side}`;
    }),
    edge('╰', '', `1;${ORANGE}`, update ? `↑ ${update} is out` : '', '╯'),
  ];
};

// A role that the kit has today and the pack names, or null when there is
// none: a pack also names roles of later plugins, or only a few.
export const pickPersona = (pack, kitRoles, random) => {
  const roles = kitRoles.filter((role) => pack?.roles[role]);
  if (!roles.length) return null;
  const role = roles[Math.floor(random * roles.length)];
  return { role, accent: pack.accent, ...pack.roles[role] };
};

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
};

const OWN_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const kitRoles = () => {
  const agents = readdirSync(join(OWN_ROOT, 'agents')).filter((name) => name.endsWith('.md')).map((name) => name.slice(0, -3));
  return [...new Set([...Object.keys(readJson(join(OWN_ROOT, 'roles.json'))?.roles ?? {}), ...agents])];
};

// A stack plugin shows only when Claude Code installed it for this project,
// at user scope or at the project or local scope of this folder.
const STACK_PLUGINS = ['mochi-react', 'mochi-python'];
const pluginRoot = resolve(process.env.CLAUDE_PLUGIN_ROOT || OWN_ROOT);
const installedVersions = (projectDir) => {
  const own = [['mochi', readJson(join(pluginRoot, '.claude-plugin', 'plugin.json'))?.version]];
  const configDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const plugins = readJson(join(configDir, 'plugins', 'installed_plugins.json'))?.plugins ?? {};
  // Version 1 of the file has one object for each key, not a list.
  const installs = (key) => (Array.isArray(plugins[key]) ? plugins[key] : []);
  const mochiKey = Object.keys(plugins).find(
    (key) => key.startsWith('mochi@') && installs(key).some((entry) => resolve(entry.installPath ?? '') === pluginRoot),
  );
  // A directory marketplace runs each plugin from its source folder, not from
  // the installPath, so the version that runs is in that folder. macOS can
  // give the same non-ASCII path in two Unicode forms, so compare in one.
  const fromSource = !mochiKey;
  const directoryMarketplace = () => {
    const known = readJson(join(configDir, 'plugins', 'known_marketplaces.json')) ?? {};
    const root = pluginRoot.normalize('NFC');
    return Object.keys(known).find((name) => {
      const location = known[name]?.installLocation;
      return location && root.startsWith(resolve(location).normalize('NFC') + sep);
    });
  };
  const marketplace = mochiKey?.slice('mochi@'.length) ?? directoryMarketplace();
  if (!marketplace) return own.filter(([, version]) => version);
  const scopeOrder = ['local', 'project', 'user'];
  const forThisProject = (name) => {
    const entry = installs(`${name}@${marketplace}`)
      .filter((entry) => !entry.projectPath || resolve(entry.projectPath) === resolve(projectDir))
      .sort((a, b) => scopeOrder.indexOf(a.scope) - scopeOrder.indexOf(b.scope))[0];
    const source = fromSource ? readJson(join(dirname(pluginRoot), name, '.claude-plugin', 'plugin.json')) : undefined;
    return entry && (source?.version ?? entry.version);
  };
  return [...own, ...STACK_PLUGINS.map((name) => [name, forThisProject(name)])].filter(([, version]) => version);
};

// A failed request is cached too, so an offline machine does not wait at
// each start.
const RELEASES_URL = 'https://api.github.com/repos/negimatare/negima-mochi/releases/latest';
const CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
const DATA_DIR = process.env.CLAUDE_PLUGIN_DATA || tmpdir();
const latestRelease = async () => {
  if (process.env.MOCHI_UPDATE_CHECK === '0') return {};
  const cacheFile = join(DATA_DIR, 'negima-mochi-latest-release.json');
  const cached = readJson(cacheFile);
  const age = Date.now() - cached?.checkedAt;
  if (age >= 0 && age < CHECK_INTERVAL_MS) return cached;
  let { version, publishedAt } = cached ?? {};
  try {
    const response = await fetch(RELEASES_URL, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'negima-mochi' },
      signal: AbortSignal.timeout(1500),
    });
    if (response.ok) {
      const release = await response.json();
      version = String(release.tag_name ?? '').replace(/^v/, '') || version;
      publishedAt = release.published_at;
    }
  } catch {}
  try {
    mkdirSync(dirname(cacheFile), { recursive: true });
    writeFileSync(cacheFile, JSON.stringify({ checkedAt: Date.now(), version, publishedAt }));
  } catch {}
  return { version, publishedAt };
};

const isOlder = (installed, latest) => {
  const [a, b] = [installed, latest].map((version) => String(version).split('.').map((part) => parseInt(part, 10) || 0));
  const index = [0, 1, 2].find((i) => a[i] !== b[i]);
  return index !== undefined && a[index] < b[index];
};

// True one time after an update: the running version is newer than the newest
// one that a banner has shown. With nothing remembered, it is a first run.
const justUpdated = (running) => {
  const file = join(DATA_DIR, 'negima-mochi-seen-version.json');
  const seen = readJson(file)?.version;
  if (!running || (seen && !isOlder(seen, running))) return false;
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(file, JSON.stringify({ version: running }));
    return Boolean(seen);
  } catch {
    return false;
  }
};

const label = (plugin) => plugin.replace(/^mochi-/, '').replace(/^./, (letter) => letter.toUpperCase());

const main = async () => {
  if (process.env.MOCHI_BANNER === '0') return;
  const input = readJson(0);
  if (!['startup', 'clear'].includes(input?.source)) return;
  const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || '.';
  const versions = installedVersions(projectDir);
  const { version: latest, publishedAt } = await latestRelease();
  const updated = justUpdated(versions.find(([plugin]) => plugin === 'mochi')?.[1]);
  const lines = drawBanner({
    persona: pickPersona(resolvePack(chosenPack()), kitRoles(), Math.random()),
    // In a worktree session, the project folder can stay the main checkout.
    status: workStatus(input.cwd || projectDir),
    versions: versions.map(([plugin, version]) => `${label(plugin)} ${version}`).join(' · '),
    update: latest && versions.some(([, version]) => isOlder(version, latest)) ? latest : null,
    face: faceOf({ now: new Date(), released: publishedAt, updated, random: Math.random() }),
    columns: Number(process.env.COLUMNS) || undefined,
    plain: 'NO_COLOR' in process.env,
  });
  // An empty line above and below sets the banner apart from the hook's label.
  // The exit ends a connect that the fetch timeout left open, which would
  // hold the session start for up to 10 s.
  process.stdout.write(JSON.stringify({ systemMessage: `\n\n${lines.join('\n')}\n\n` }), () => process.exit(0));
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

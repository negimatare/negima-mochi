// Display names for role IDs, from a persona pack. A name is for the person
// only: it never goes into a role's prompt, step folder or result, so every
// file and script keeps the role ID, and a role behaves the same in every
// pack.
//
//   node persona.mjs name <role>
//        the pack's name of the role, else the role ID.
//   node persona.mjs label <role> [--model <model>/<effort>] [<detail>...]
//        the line that starts an Agent launch's description, for example
//        "Ashina no Tengu · finder (sonnet/high) — Ruby app/". With no name
//        (the pack "none", or a role the pack leaves out) the "<name> · "
//        part is left out.
//   node persona.mjs env
//        the SessionStart hook: writes the plugin option persona_pack
//        (CLAUDE_PLUGIN_OPTION_PERSONA_PACK) to $CLAUDE_ENV_FILE as
//        MOCHI_PERSONA_PACK, so that the scripts of the session's Bash
//        commands see it. Claude Code runs that file as shell code, so only
//        an ID that matches PACK_ID is written. Prints nothing and exits 0.
//
// The pack is MOCHI_PERSONA_PACK, else CLAUDE_PLUGIN_OPTION_PERSONA_PACK (a
// hook), else sekiro. A user pack, ~/.config/negimatare/personas/<id>.json,
// comes before the bundled one of the same ID (../personas/<id>.json). A
// pack that cannot be read, or breaks pack.schema.json, is skipped with one
// warning line on standard error, and a pack ID that no folder has gives
// the default pack. Nothing here fails a flow: name and label exit 0 on any
// pack problem. Wrong arguments exit 2.
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './json-schema.mjs';

export const BUNDLED = fileURLToPath(new URL('../personas/', import.meta.url));
export const DEFAULT_PACK = 'sekiro';
export const PACK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const userPacks = (home = homedir()) => join(home, '.config/negimatare/personas');

const notGiven = (raw) => raw === undefined || raw === null || String(raw).trim() === '' || /^\$\{user_config\.[A-Za-z0-9_]+\}$/.test(String(raw).trim());

// The pack ID that the session chose.
export const chosenPack = (env = process.env) => {
  for (const raw of [env.MOCHI_PERSONA_PACK, env.CLAUDE_PLUGIN_OPTION_PERSONA_PACK]) if (!notGiven(raw)) return String(raw).trim();
  return DEFAULT_PACK;
};

// { pack } or { problem }; { missing: true } when there is no such file.
const readPack = (path, id, schema) => {
  let pack;
  try {
    pack = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { missing: true };
    return { problem: error.code ? `cannot be read (${error.code})` : `is not valid JSON (${error.message})` };
  }
  const invalid = validate(pack, schema);
  if (invalid.length) return { problem: invalid[0] };
  if (pack.id !== id) return { problem: `its id is ${pack.id}, not its file name ${id}` };
  return { pack };
};

// The pack to show, or null for no names. Never throws: each problem goes
// into one warning line.
export const resolvePack = (id, { home = homedir(), bundled = BUNDLED, warn = (line) => console.error(line) } = {}) => {
  const problems = [];
  let pack = null;
  try {
    if (id === 'none') return null;
    const schema = JSON.parse(readFileSync(join(bundled, 'pack.schema.json'), 'utf8'));
    let wanted = id;
    if (!PACK_ID.test(wanted)) {
      problems.push(`"${id}" is no pack ID; the ${DEFAULT_PACK} pack shows`);
      wanted = DEFAULT_PACK;
    }
    const user = join(userPacks(home), `${wanted}.json`);
    const mine = readPack(user, wanted, schema);
    if (mine.pack) return (pack = mine.pack);
    if (mine.problem) problems.push(`${user} is ignored (${mine.problem})`);
    const own = readPack(join(bundled, `${wanted}.json`), wanted, schema);
    if (own.pack) return (pack = own.pack);
    if (wanted !== DEFAULT_PACK) {
      if (!mine.problem) problems.push(`no persona pack "${wanted}"; the ${DEFAULT_PACK} pack shows`);
      pack = readPack(join(bundled, `${DEFAULT_PACK}.json`), DEFAULT_PACK, schema).pack ?? null;
    }
    if (!pack) problems.push('no bundled pack could be read; role IDs show');
    return pack;
  } catch (error) {
    problems.push(`${error.message}; role IDs show`);
    return (pack = null);
  } finally {
    if (problems.length) warn(`persona: ${problems.join('; ')}.`);
  }
};

export const nameOf = (pack, role) => pack?.roles?.[role]?.name ?? null;

export const labelOf = (pack, role, { model = null, detail = null } = {}) => {
  const name = nameOf(pack, role);
  return `${name ? `${name} · ` : ''}${role}${model ? ` (${model})` : ''}${detail ? ` — ${detail}` : ''}`;
};

// The names of the session's pack: { name(role), label(role, options) }.
export const personas = ({ env = process.env, ...options } = {}) => {
  const pack = resolvePack(chosenPack(env), options);
  return { pack, name: (role) => nameOf(pack, role) ?? role, label: (role, labelOptions) => labelOf(pack, role, labelOptions) };
};

// The hook's line for $CLAUDE_ENV_FILE, or null for a value that is no ID.
export const envLine = (raw) => {
  const id = notGiven(raw) ? DEFAULT_PACK : String(raw).trim();
  return PACK_ID.test(id) ? `\nexport MOCHI_PERSONA_PACK=${id}\n` : null;
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'env') {
    try {
      const line = envLine(process.env.CLAUDE_PLUGIN_OPTION_PERSONA_PACK);
      if (line === null) console.error('persona: the option persona_pack is no pack ID; the default pack shows.');
      else if (process.env.CLAUDE_ENV_FILE) appendFileSync(process.env.CLAUDE_ENV_FILE, line);
    } catch (error) {
      console.error(`persona: ${error.message}`);
    }
    process.exit(0);
  }
  const at = args.indexOf('--model');
  const model = at === -1 ? null : args[at + 1];
  const rest = at === -1 ? args : args.filter((_, index) => index !== at && index !== at + 1);
  const [role, ...detail] = rest;
  if (!['name', 'label'].includes(command) || !role || (at !== -1 && !model)) {
    console.error('usage: node persona.mjs name <role> | label <role> [--model <model>/<effort>] [<detail>...] | env');
    process.exit(2);
  }
  const shown = personas();
  console.log(command === 'name' ? shown.name(role) : shown.label(role, { model, detail: detail.join(' ') || null }));
}

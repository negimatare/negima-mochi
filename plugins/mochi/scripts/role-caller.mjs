// Who makes a tool call, for the hooks that hold the kit's roles to their
// access (guard-roles.mjs): the main session, an agent of a kit plugin with
// its access, a forked role, or an agent the kit does not know.
//
//   callerOf(input) -> { kind, ... }
//
// - No agent_id: { kind: 'main' }.
// - An agent of a kit plugin (agent_type mochi:<name>, or <plugin>:<name>
//   for a plugin in the stack registry, registry.mjs): { kind: 'agent',
//   access, role, name, repo, folder, fallback }. A role in that plugin's
//   roles.json has the role's access; every other agent of a kit plugin is
//   read-only (kit-rules.mjs fails one that has a write tool). When .mochi/
//   is not the kit's own (state-dirs.mjs), or the registry folder is not the
//   user's own (registry.mjs), every <plugin>:<name> agent counts as
//   read-only: when either may be tampered with, the safe side is to block
//   writes.
// - A fork reports agent_type general-purpose. Its transcript's first line
//   (<transcript_path minus .jsonl>/subagents/agent-<agent_id>.jsonl, a
//   layout Claude Code does not document) starts with "Base directory for
//   this skill: <dir>": when <dir> is the real folder of a forked role's
//   skill in this plugin, it is that role. A spoofed line can only make a
//   caller stricter.
// - Anything else: { kind: 'other' }, which no hook holds.
//
// `folder` is the step folder the caller is bound to: the one
// .mochi/runs/<id>/<nn>-<role> path in the first message of its transcript
// (a subagent's prompt, a fork's "The step folder: <args>"), when that folder
// is the kit's own, really is that path, and holds a request.json of a
// read-only role for this repository. Zero paths, or two, bind none. When
// the transcript cannot be read, `fallback` is true and `folder` null: the
// hook then allows an open step folder (stepFolder() below), and binds the
// agent to the first run it writes in (bindRun()).
import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRegistry, registryRefused } from './registry.mjs';
import { inside, realPath } from './real-path.mjs';
import { hostileState } from './state-dirs.mjs';

export const ROOT = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const FIRST_LINE_CAP = 256 * 1024;
const AGENT_ID = /^[a-z0-9]+$/;
// A step folder's place below the repository, whatever the repository's
// path holds (a space, quotes): the folder is built from this repository.
const STEP_PATH = /\.mochi\/runs\/([A-Za-z0-9._-]+)\/(\d{2,}-[a-z-]+)/g;

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};
const realOrNull = (path) => {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
};
const gitTop = (cwd) => {
  try {
    return realpathSync.native(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
  } catch {
    return null;
  }
};
const pluginName = (root) => readJson(join(root, '.claude-plugin/plugin.json'))?.name;
const rolesOf = (root) => readJson(join(root, 'roles.json'))?.roles ?? {};

// The text of the first message of an agent's transcript, or null when it
// cannot be read: a bad agent_id or transcript_path, no file, a first line
// over the cap, or JSON that is not a message.
export const firstMessage = (input) => {
  const { agent_id: id, transcript_path: transcript } = input;
  if (typeof id !== 'string' || !AGENT_ID.test(id)) return null;
  if (typeof transcript !== 'string' || !isAbsolute(transcript) || !transcript.endsWith('.jsonl')) return null;
  const path = join(transcript.slice(0, -'.jsonl'.length), 'subagents', `agent-${id}.jsonl`);
  let fd;
  try {
    fd = openSync(path, 'r');
    const buffer = Buffer.alloc(FIRST_LINE_CAP);
    const length = readSync(fd, buffer, 0, FIRST_LINE_CAP, 0);
    const text = buffer.subarray(0, length).toString('utf8');
    const end = text.indexOf('\n');
    if (end === -1 && length === FIRST_LINE_CAP) return null;
    const content = JSON.parse(end === -1 ? text : text.slice(0, end))?.message?.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map((block) => (typeof block?.text === 'string' ? block.text : '')).join('\n');
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
};

// The forked role whose skill folder the first message names, or null.
const SKILL_LINE = 'Base directory for this skill: ';
const forkedRole = (message, root, roles) => {
  const line = message?.split('\n')[0] ?? '';
  if (!line.startsWith(SKILL_LINE)) return null;
  const real = realOrNull(line.slice(SKILL_LINE.length).trim());
  for (const [id, role] of Object.entries(roles))
    if (role['runs-as']?.context === 'fork' && real && real === realOrNull(join(root, 'skills', role['runs-as'].skill))) return id;
  return null;
};

// The step folder at `folder`, checked: the kit's own .mochi/, the real
// path is the path, and its request.json names a read-only role and this
// repository. Returns { folder, request, run } or null.
export const stepFolder = (repo, folder, roles = rolesOf(ROOT)) => {
  if (!repo || hostileState(repo, '.mochi')) return null;
  // The real path must be the folder's own spelling below the repository:
  // no link at runs/, at the run or at the step.
  const real = realOrNull(folder);
  if (!real || real !== join(repo, '.mochi/runs', basename(dirname(resolve(folder))), basename(resolve(folder)))) return null;
  const request = readJson(join(real, 'request.json'));
  if (!request || request.step !== basename(real) || roles[request.role]?.access !== 'read-only') return null;
  if (realOrNull(request.repo) !== repo) return null;
  return { folder: real, request, run: basename(dirname(real)) };
};

// The one step folder that a first message names, checked; or null.
const boundFolder = (message, repo, roles) => {
  const found = new Set();
  for (const [, run, step] of message.matchAll(STEP_PATH)) found.add(join(repo, '.mochi/runs', run, step));
  if (found.size !== 1) return null;
  return stepFolder(repo, [...found][0], roles)?.folder ?? null;
};

// The run that a fallback agent was bound to, from .mochi/agents/<agent_id>.
export const boundRun = (repo, id) => {
  if (!AGENT_ID.test(id ?? '') || hostileState(repo, '.mochi', '.mochi/agents')) return null;
  try {
    return readFileSync(join(repo, '.mochi/agents', id), 'utf8').trim() || null;
  } catch {
    return null;
  }
};
// Records the run of a fallback agent's first write; false when it cannot.
export const bindRun = (repo, id, run) => {
  if (!AGENT_ID.test(id ?? '') || hostileState(repo, '.mochi', '.mochi/agents')) return false;
  mkdirSync(join(repo, '.mochi/agents'), { recursive: true });
  writeFileSync(join(repo, '.mochi/agents', id), `${run}\n`);
  return true;
};

// The root of the kit plugin named `plugin`, null for one the kit does not
// know, or 'hostile' when the registry is not the kit's own.
const pluginRoot = (plugin, repo, root) => {
  if (plugin === pluginName(root)) return root;
  if (!repo) return null;
  // A .mochi/ that a change brought, or a registry folder that is not the
  // user's own, counts as hostile, so the plugin's agents stay read-only.
  if (hostileState(repo, '.mochi') || registryRefused(repo)) return 'hostile';
  // A registry that cannot be read, or an entry whose folder is gone, names
  // no plugin: its agents are unknown, as with no entry.
  let entries = [];
  try {
    entries = readRegistry(repo);
  } catch {
    entries = [];
  }
  const entry = entries.find((candidate) => candidate.plugin === plugin);
  return (entry && realOrNull(entry.root)) ?? null;
};

export const callerOf = (input, root = ROOT) => {
  if (!input.agent_id) return { kind: 'main' };
  const cwd = typeof input.cwd === 'string' && existsSync(input.cwd) && statSync(input.cwd).isDirectory() ? input.cwd : process.cwd();
  const repo = gitTop(cwd);
  const type = String(input.agent_type ?? '');
  const roles = rolesOf(root);
  const message = firstMessage(input);
  let role = null;
  let name = type;
  let plugin = pluginName(root);
  let access;
  if (type.includes(':')) {
    const agent = type.slice(type.indexOf(':') + 1);
    plugin = type.slice(0, type.indexOf(':'));
    const at = pluginRoot(plugin, repo, root);
    if (!at) return { kind: 'other' };
    name = agent;
    if (at === 'hostile') access = 'read-only';
    else {
      // roles.json names a role's agent by its frontmatter name; every
      // other agent of the plugin is read-only.
      const own = Object.entries(rolesOf(at)).find(([, entry]) => entry['runs-as']?.agent === agent);
      role = own?.[0] ?? null;
      access = own ? own[1].access : 'read-only';
    }
  } else if (type === 'general-purpose') {
    role = forkedRole(message, root, roles);
    if (!role) return { kind: 'other' };
    name = role;
    access = roles[role].access;
  } else return { kind: 'other' };
  const caller = { kind: 'agent', access, role, name, plugin, repo, cwd, folder: null, fallback: false, agentId: input.agent_id };
  if (access !== 'read-only' || !repo) return caller;
  if (message === null) return { ...caller, fallback: true };
  return { ...caller, folder: boundFolder(message, repo, roles) };
};


const sameFile = (a, b) => {
  try {
    const [x, y] = [statSync(a), statSync(b)];
    return x.dev === y.dev && x.ino === y.ino;
  } catch {
    return false;
  }
};

// Whether a read-only caller may write `path` (absolute, or relative to its
// folder): { folder, run } when it may (run is set when a fallback write
// binds the agent to that run), or { problem } with one of: 'path' (no
// path, a `..` segment, or a name that starts with -), 'request' (the
// folder's request.json, by device and inode, so that a case variant on a
// disk that folds case is caught too), 'outside', 'run' (a folder of
// another run than the one the agent is bound to) or 'none' (no folder).
export const writeTarget = (caller, path) => {
  if (typeof path !== 'string' || !path) return { problem: 'path' };
  if (path.split(/[\\/]/).includes('..') || basename(path).startsWith('-')) return { problem: 'path' };
  const target = realPath(isAbsolute(path) ? path : resolve(caller.cwd, path));
  let folder = caller.folder;
  let run = null;
  if (!folder && caller.fallback) {
    const runs = join(caller.repo, '.mochi/runs');
    const parts = inside(runs, target) ? relative(runs, target).split(sep) : [];
    const found = parts.length >= 3 ? stepFolder(caller.repo, join(runs, parts[0], parts[1])) : null;
    if (found && !existsSync(join(found.folder, 'result.json'))) {
      const bound = boundRun(caller.repo, caller.agentId);
      if (bound && bound !== found.run) return { problem: 'run' };
      folder = found.folder;
      run = bound ? null : found.run;
    }
  }
  if (!folder) return { problem: caller.fallback ? 'outside' : 'none' };
  if (target === folder || !inside(folder, target)) return { problem: 'outside' };
  if (sameFile(target, join(folder, 'request.json'))) return { problem: 'request' };
  return { folder, run };
};

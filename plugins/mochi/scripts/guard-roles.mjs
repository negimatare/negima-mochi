// PreToolUse on Bash, Write, Edit, MultiEdit and NotebookEdit: holds the
// kit's read-only roles to reading, and keeps every agent from answering a
// finding as the user. Who calls comes from role-caller.mjs.
//
// - Any agent (an agent_id in the input): a findings-file.mjs `answer` with a
//   --by other than `builder` is blocked. Only the main session records the
//   user's answer. It is checked in the words, also of a command line inside
//   a word (sh -c "..."), so that quoting does not hide it.
// - A read-only role (contract/role-contract.md, `access`): the file tools
//   write only inside its own step folder, never its request.json; Bash runs
//   only read commands (read-commands.mjs), and its redirections write only
//   where the file tools may.
// - The main session, the write and git roles and agents the kit does not
//   know: nothing else.
//
// A blocked call exits 2 with a reason on stderr that says what to do
// instead; the role sees it and goes on. Input that is not a hook's exits 0.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bashProblem } from './read-commands.mjs';
import { bindRun, callerOf, writeTarget } from './role-caller.mjs';
import { parseCommands } from './shell-commands.mjs';

const FILE_TOOLS = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };

const BY_USER =
  'Only the main session records the user\'s answer to a finding. Answer as `--by builder`, or leave the finding for the coordinator to ask the user.';

// Whether a command line answers a finding as anyone but the builder: a
// command whose words call findings-file.mjs `answer` (by its path, or by a
// variable or substitution on a line whose words name findings-file), with
// a --by whose value is not builder. A word that holds a command line
// itself (sh -c "...", eval "...") is read the same way. A heredoc body, a
// grep pattern or a --reason that only mention the flag are data.
export const answersAsUser = (text, depth = 0) => {
  const { commands } = parseCommands(text);
  const named = commands.some(({ words }) => words.some(({ value }) => value.includes('findings-file')));
  for (const { words } of commands) {
    const values = words.map(({ value }) => value);
    const calls = values.some((value) => /findings-file\.mjs$/.test(value)) || (named && values.slice(0, 3).some((value) => /[$`]/.test(value)));
    if (calls && values.includes('answer'))
      for (let at = 0; at < values.length; at += 1) {
        const by = values[at].startsWith('--by=') ? values[at].slice('--by='.length) : values[at] === '--by' ? values[at + 1] : undefined;
        if (by !== undefined && by !== 'builder') return true;
      }
    if (depth < 3 && values.some((value) => value.includes('findings-file') && /\s/.test(value) && answersAsUser(value, depth + 1))) return true;
  }
  return false;
};

const who = (caller) => (caller.role ? `the ${caller.role} role` : `the agent ${caller.name}`);

// The reason a write to `path` is blocked for a read-only caller, or null;
// `binds` collects the run a fallback write binds the agent to.
export const writeProblem = (caller, path, binds) => {
  if (!caller.repo)
    return `mochi: ${who(caller)} is read-only, and your shell's folder ${caller.cwd} is outside the project's repository, so the hook cannot find your step folder. cd back into the project first.`;
  const { problem, folder, run } = writeTarget(caller, path);
  if (run) binds.add(run);
  if (!problem) return null;
  const where = folder ?? caller.folder;
  const reasons = {
    path: `${path} is not a plain path (a \`..\` segment, or a name that starts with -).`,
    request: 'request.json is your coordinator\'s request, and stays as it wrote it.',
    run: 'that folder belongs to another run than the one you write in.',
    outside: `${path} is outside your step folder.`,
    none: 'you have no step folder, so you write no file.',
  };
  const instead = where
    ? `Write only inside your step folder ${where} (never its request.json), with a quoted heredoc: cat > ${where}/<file> <<'EOF'.`
    : caller.fallback
      ? 'Write only inside your open step folder, below .mochi/runs/.'
      : 'Put what you found in your reply.';
  return `mochi: ${who(caller)} is read-only, so this write is blocked: ${reasons[problem]} ${instead}`;
};

const checks = (caller, input, binds) => {
  const command = input.tool_name === 'Bash' ? input.tool_input?.command : undefined;
  if (typeof command === 'string' && answersAsUser(command)) return `mochi: this call is blocked. ${BY_USER}`;
  if (caller.kind !== 'agent' || caller.access !== 'read-only') return null;
  const key = FILE_TOOLS[input.tool_name];
  if (key) return writeProblem(caller, input.tool_input?.[key], binds);
  if (typeof command !== 'string') return null;
  return bashProblem(caller, command, { who: who(caller), writeProblem: (path) => writeProblem(caller, path, binds) });
};

// The reason this call is blocked, or null. A fallback write that is let
// through binds the agent to its run (role-caller.mjs).
export const decide = (input) => {
  const caller = callerOf(input);
  if (caller.kind === 'main') return null;
  const binds = new Set();
  const reason = checks(caller, input, binds);
  if (reason) return reason;
  if (binds.size > 1) return 'mochi: this call writes into two runs; a read-only role writes in one step folder.';
  if (binds.size === 1 && !bindRun(caller.repo, caller.agentId, [...binds][0]))
    return 'mochi: the run that this write binds you to cannot be recorded, so the write is blocked. Put what you found in your reply.';
  return null;
};

// The real path on both sides: the plugin can sit below a symbolic link,
// such as /tmp or /var on macOS. Input that is not a hook's, or that has no
// agent_id (the main session), goes through. For an agent, a check that
// throws blocks the call: the hook cannot tell that it is safe.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input = null;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    input = null;
  }
  if (!input?.agent_id) process.exit(0);
  let reason;
  try {
    reason = decide(input);
  } catch (error) {
    reason = `mochi: the role check of this call failed (${error.message}), so the call is blocked. Say so in your result, and go on without it.`;
  }
  if (reason) {
    process.stderr.write(reason);
    process.exit(2);
  }
  process.exit(0);
}

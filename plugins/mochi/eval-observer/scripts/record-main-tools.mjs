// PostToolUse hook of the eval observer: appends each tool call of the main
// session to .eval/main-tools.txt. The Stop hook copies the lines into
// end-state.txt as
//
//   main-<tool> <path>       a Read, Edit, Write, Grep or Glob, the path
//                            relative to the project root (`.` for a Grep or
//                            Glob with no path)
//   main-bash <command>      the first line of a Bash command
//   main-skill <name>        a skill that the main session ran
//
// so that a grader sees what the coordinator itself read, not what its
// roles read. A call inside a subagent or a forked skill has an agent_id in
// its hook input; the main session's has none. It writes only where the
// fixture made .eval/, always exits 0, and prints nothing.
import { appendFileSync, existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

// The real path, also for a file that is gone, so that /var and /private/var
// on macOS give the same relative path.
const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return join(real(dirname(path)), basename(path));
  }
};

try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd;
  const evalDir = join(root, '.eval');
  const tool = input.tool_input ?? {};
  const path = (value) => relative(real(root), real(resolve(input.cwd ?? root, value ?? '.'))) || '.';
  const line = {
    Read: () => `main-read ${path(tool.file_path)}`,
    Edit: () => `main-edit ${path(tool.file_path)}`,
    Write: () => `main-write ${path(tool.file_path)}`,
    Grep: () => `main-grep ${path(tool.path)}`,
    Glob: () => `main-glob ${path(tool.path)}`,
    Bash: () => `main-bash ${String(tool.command ?? '').split('\n')[0]}`,
    Skill: () => `main-skill ${tool.skill}`,
  }[input.tool_name];
  if (line && !input.agent_id && existsSync(evalDir)) appendFileSync(join(evalDir, 'main-tools.txt'), `${line()}\n`);
} catch {}

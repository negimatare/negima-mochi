// What a hook can see of a Bash call: the folders it was about, and the files
// it changed. Both are best effort. mochi-react and mochi-python keep the same
// copy of this file.
import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// Claude Code lists the changed files in a beta field, and only in some
// permission modes: anything else than a list of paths counts as none.
const changedFiles = (input) => {
  const files = input.tool_response?.bashEditDiff?.changedFiles;
  return Array.isArray(files) ? files.filter((file) => typeof file === 'string') : [];
};

// A glob names the folder before its first pattern: src/a*.ts gives src/.
const beforeGlob = (word) => {
  const glob = word.search(/[*?[{]/);
  return glob === -1 ? word : word.slice(0, word.lastIndexOf('/', glob) + 1);
};

// This splits the command into words and does not parse the shell: a word
// that only looks like a path costs a lookup, at worst a convention too many.
const pathsIn = (command, cwd) =>
  [...new Set(command.split(/[\s'"`=<>|&;()]+/).map(beforeGlob))]
    .filter(Boolean)
    .map((word) => resolve(cwd, word))
    .filter((path) => existsSync(path));

export function foldersOfBashCall(input) {
  const named = pathsIn(input.tool_input?.command ?? '', input.cwd).map((path) => (statSync(path).isDirectory() ? path : dirname(path)));
  return [...new Set([...named, ...changedFiles(input).map((file) => dirname(file)), input.cwd])];
}

// The files that a Write, an Edit or a Bash call left on disk. Bash can also
// delete a file, and a linter fails on a path that is gone.
export function writtenFiles(input) {
  if (input.tool_name === 'Bash') return changedFiles(input).filter((file) => existsSync(file));
  return input.tool_input?.file_path ? [input.tool_input.file_path] : [];
}

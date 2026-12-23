// The added and removed lines of a unified diff, by file and line number,
// and the numbered diff that the review gives its roles.
//
//   addedLines(diffText)   → Map<path, Map<line number, text>>
//   removedLines(diffText) → Map<path, Map<old line number, text>>
//   shownLines(diffText)   → Map<path, Set<line number>>: the added and the
//                            context lines, by their number in the new file
//   movedLine(diffText, path, line) → where that line of the old file is in
//                            the new one, or null when the new one lacks it
//   numbered(diffText)     → the diff with each body line's number in the
//                            new file in front of it
//   newLineAt(diffText, position, path) → the new-file line of the diff's
//                            line at that position, or null
//
//   node diff-lines.mjs --numbered <from> [<to>] -- <path>...
//     Prints `git diff <from> [<to>] -- <path>...` numbered: each added and
//     context line starts with its line number in the file at <to> (the
//     working tree without <to>), a removed line with blanks. A role cites
//     that number, never the line's position in the diff file.
//
// A deleted file has no entry in addedLines, a new file none in
// removedLines. Paths are git's, relative to the repository root, with a
// quoted path (core.quotePath) unquoted. Both readers take a plain or a
// numbered diff, and tell them apart for each hunk.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The width of the number column of a numbered diff, then one space.
const WIDTH = 6;
const NUMBER = WIDTH + 1;

const unquote = (path) => {
  if (!path.startsWith('"')) return path;
  const bytes = [];
  const body = path.slice(1, -1);
  for (let at = 0; at < body.length; at++) {
    if (body[at] !== '\\') {
      bytes.push(...Buffer.from(body[at]));
      continue;
    }
    const next = body[++at];
    if (/[0-7]/.test(next)) {
      bytes.push(parseInt(body.slice(at, at + 3), 8));
      at += 2;
    } else bytes.push({ n: 10, t: 9, '"': 34, '\\': 92 }[next] ?? next.charCodeAt(0));
  }
  return Buffer.from(bytes).toString('utf8');
};

const stripPrefix = (path) => unquote(path).replace(/^[a-z]\//, '');

// The body lines of a diff, each as { kind, text, old, new, path, at }:
// kind is "+", "-", " " or "\\"; old and new are the line numbers in the old
// and the new file (null where the line is not in it); at is the line's
// position in the diff, from 1. A hunk is numbered when none of its body
// lines starts with "+" or "-": a plain hunk always has one.
const walk = (diff) => {
  const lines = diff.split('\n');
  const body = [];
  const files = [];
  let oldPath = null;
  let newPath = null;
  for (let at = 0; at < lines.length; at++) {
    const text = lines[at];
    if (text.startsWith('diff --git ')) {
      oldPath = null;
      newPath = null;
      continue;
    }
    if (text.startsWith('--- ')) {
      const path = text.slice(4).replace(/\t.*$/, '');
      oldPath = path === '/dev/null' ? null : stripPrefix(path);
      continue;
    }
    if (text.startsWith('+++ ')) {
      const path = text.slice(4).replace(/\t.*$/, '');
      newPath = path === '/dev/null' ? null : stripPrefix(path);
      files.push({ old: oldPath, new: newPath });
      continue;
    }
    const hunk = text.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (!hunk) continue;
    let oldLine = Number(hunk[1]);
    let oldLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
    let newLine = Number(hunk[3]);
    let newLeft = hunk[4] === undefined ? 1 : Number(hunk[4]);
    let end = at + 1;
    while (end < lines.length && !lines[end].startsWith('@@ ') && !lines[end].startsWith('diff --git ')) end++;
    const numberedHunk = !lines.slice(at + 1, end).some((line) => line.startsWith('+') || line.startsWith('-'));
    let next = at + 1;
    while (next < end && (oldLeft > 0 || newLeft > 0)) {
      const raw = lines[next];
      const position = next + 1;
      next++;
      if (raw.startsWith('\\')) {
        body.push({ kind: '\\', text: raw, old: null, new: null, path: newPath ?? oldPath, at: position });
        continue;
      }
      const kind = numberedHunk ? raw.charAt(NUMBER) || ' ' : raw.charAt(0) || ' ';
      const content = numberedHunk ? raw.slice(NUMBER + 1) : raw.slice(1);
      if (kind === '+') {
        body.push({ kind, text: content, old: null, new: newLine, path: newPath, oldPath, at: position });
        newLine++;
        newLeft--;
      } else if (kind === '-') {
        body.push({ kind, text: content, old: oldLine, new: null, path: newPath, oldPath, at: position });
        oldLine++;
        oldLeft--;
      } else {
        body.push({ kind: ' ', text: content, old: oldLine, new: newLine, path: newPath, oldPath, at: position });
        oldLine++;
        newLine++;
        oldLeft--;
        newLeft--;
      }
    }
    at = next - 1;
  }
  return { body, files };
};

const parse = (diff) => {
  const { body, files: headers } = walk(diff);
  const files = new Map();
  const removed = new Map();
  for (const header of headers) {
    if (header.new) files.set(header.new, new Map());
    if (header.old) removed.set(header.old, new Map());
  }
  for (const line of body) {
    if (line.kind === '+' && line.path) files.get(line.path)?.set(line.new, line.text);
    if (line.kind === '-' && line.oldPath) removed.get(line.oldPath)?.set(line.old, line.text);
  }
  return { files, removed };
};

export const addedLines = (diff) => parse(diff).files;
export const removedLines = (diff) => parse(diff).removed;
export const shownLines = (diff) => {
  const shown = new Map();
  for (const { path, new: line } of walk(diff).body) {
    if (!path || line === null) continue;
    if (!shown.has(path)) shown.set(path, new Set());
    shown.get(path).add(line);
  }
  return shown;
};

// A line of the old file that no hunk removes moves by the lines that the
// hunks before it remove and add. The diff must not follow renames.
export const movedLine = (diff, path, line) => {
  const { body } = walk(diff);
  const gone = body.filter((entry) => entry.kind === '-' && entry.oldPath === path).map((entry) => entry.old);
  if (gone.includes(line)) return null;
  let moved = line - gone.filter((old) => old < line).length;
  for (const entry of body) if (entry.kind === '+' && entry.path === path && entry.new <= moved) moved++;
  return moved;
};

// The diff with each body line's new-file number in front: a plain diff is
// numbered, a numbered one is printed again as it is.
export const numbered = (diff) => {
  const { body } = walk(diff);
  const byPosition = new Map(body.map((line) => [line.at, line]));
  return diff
    .split('\n')
    .map((text, index) => {
      const line = byPosition.get(index + 1);
      if (!line || line.kind === '\\') return text;
      if (text.length > NUMBER && text.charAt(WIDTH) === ' ' && /^ *\d* *$/.test(text.slice(0, WIDTH)) && line.text === text.slice(NUMBER + 1)) return text;
      const number = line.new === null ? '' : String(line.new);
      return `${number.padStart(WIDTH)} ${line.kind}${line.text}`;
    })
    .join('\n');
};

// The new-file line of the diff's line at a position (from 1), when that
// line is an added or a context line of the path; else null.
export const newLineAt = (diff, position, path) => {
  const line = walk(diff).body.find((entry) => entry.at === position);
  return line && line.path === path && line.new !== null ? line.new : null;
};

const isMain = () => {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};

if (isMain()) {
  const args = process.argv.slice(2);
  const dashes = args.indexOf('--');
  const refs = (dashes === -1 ? args : args.slice(0, dashes)).filter((arg) => arg !== '--numbered');
  const paths = dashes === -1 ? [] : args.slice(dashes + 1);
  if (args[0] !== '--numbered' || refs.length < 1 || refs.length > 2 || refs.some((ref) => ref.startsWith('-')) || !paths.length) {
    console.error('usage: node diff-lines.mjs --numbered <from> [<to>] -- <path>...');
    process.exit(2);
  }
  try {
    const diff = execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--no-renames', ...refs, '--', ...paths], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 << 20,
    });
    process.stdout.write(numbered(diff));
  } catch (error) {
    console.error(String(error.stderr || error.message).trim());
    process.exit(1);
  }
}

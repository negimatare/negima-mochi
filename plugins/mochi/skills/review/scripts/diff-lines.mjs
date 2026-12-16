// The added and removed lines of a unified diff, by file and line number.
// select-reviewers.mjs matches checklist triggers on the added lines and
// trust boundaries on both, and findings-file.mjs proposes `pre-existing`
// for a finding whose cited line is not among the added ones.
//
//   addedLines(diffText)   → Map<path, Map<line number, text>>
//   removedLines(diffText) → Map<path, Map<old line number, text>>
//
// A deleted file has no entry in addedLines, a new file none in
// removedLines. Paths are git's, relative to the repository root, with a
// quoted path (core.quotePath) unquoted.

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

const parse = (diff) => {
  const files = new Map();
  const removed = new Map();
  let current = null;
  let old = null;
  let oldLine = 0;
  let newLine = 0;
  let oldLeft = 0;
  let newLeft = 0;
  for (const text of diff.split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      if (text.startsWith('\\')) continue;
      if (text.startsWith('+')) {
        current?.set(newLine, text.slice(1));
        newLine++;
        newLeft--;
      } else if (text.startsWith('-')) {
        old?.set(oldLine, text.slice(1));
        oldLine++;
        oldLeft--;
      } else {
        oldLine++;
        newLine++;
        oldLeft--;
        newLeft--;
      }
      continue;
    }
    if (text.startsWith('diff --git ')) {
      current = null;
      old = null;
    } else if (text.startsWith('--- ')) {
      const path = text.slice(4).replace(/\t.*$/, '');
      old = path === '/dev/null' ? null : new Map();
      if (old) removed.set(stripPrefix(path), old);
    } else if (text.startsWith('+++ ')) {
      const path = text.slice(4).replace(/\t.*$/, '');
      current = path === '/dev/null' ? null : new Map();
      if (current) files.set(stripPrefix(path), current);
    } else {
      const hunk = text.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (hunk) {
        oldLine = Number(hunk[1]);
        oldLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
        newLine = Number(hunk[3]);
        newLeft = hunk[4] === undefined ? 1 : Number(hunk[4]);
      }
    }
  }
  return { files, removed };
};

export const addedLines = (diff) => parse(diff).files;
export const removedLines = (diff) => parse(diff).removed;

// Reads a command line as a shell reads it, for the hooks that check what a
// Bash call runs. It reports what it finds and decides nothing: guard-git.mjs
// looks only at the words, guard-roles.mjs also at how each word is spelled,
// at the redirections and the heredocs, and at what could not be read.
//
//   parseCommands(text) -> { commands, problems }
//
// A command is { words, redirects, heredocs }:
//   words      each { value, shape, hereString }: `value` is the word with
//              its quotes and backslashes taken away (a $(...), $((...)) or
//              backtick span stays in it as written). `shape` spells the
//              word as the shell expands it: each character as itself where
//              the shell can still expand it (unquoted, or `$` and a
//              backtick inside double quotes), QUOTED where it is literal,
//              ANSI for a $'...' string, and BOUNDARY where a quote opens
//              or closes, so that `$A""B` does not read as `$AB`.
//              hereString is true for the word after <<<.
//   redirects  each { op, target, copy }: the operator as written (2>, >>,
//              &>, <>, >|, >&, <...), its target word or null, and copy when
//              it only copies or closes a file descriptor (2>&1, >&-).
//   heredocs   each { delimiter, quoted, body }.
// Newline, ;, &, &&, |, || and the parentheses end a command; comments are
// dropped. `problems` names what is not closed: a quote, a substitution or a
// heredoc.
export const QUOTED = '\u0001';
export const BOUNDARY = '\u0002';
export const ANSI = '\u0003';

// The shape of a double-quoted string's content: globs, braces and a tilde
// are literal there, `$` and backticks still expand (a ${...} keeps its
// braces), and a backslash before one of $ ` " \ makes both characters
// literal.
const doubleShape = (content) => {
  let shape = '';
  for (let at = 0; at < content.length; at += 1) {
    const c = content[at];
    const close = c === '$' && content[at + 1] === '{' ? content.indexOf('}', at) : -1;
    if (close !== -1) {
      shape += content.slice(at, close + 1);
      at = close;
    } else if (c === '\\' && '$`"\\\n'.includes(content[at + 1] ?? '')) {
      shape += QUOTED + QUOTED;
      at += 1;
    } else shape += '*?[]{},~'.includes(c) ? QUOTED : c;
  }
  return shape;
};

export const parseCommands = (text) => {
  const commands = [];
  const problems = new Set();
  let command = { words: [], redirects: [], heredocs: [] };
  let value = '';
  let shape = '';
  let inWord = false;
  let redirect = null;
  let hereString = false;
  const heredocs = [];
  const endWord = () => {
    if (inWord) {
      const word = { value, shape, hereString };
      if (redirect) {
        redirect.target = word;
        redirect = null;
      } else command.words.push(word);
      hereString = false;
    }
    value = '';
    shape = '';
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    redirect = null;
    hereString = false;
    if (command.words.length || command.redirects.length || command.heredocs.length) commands.push(command);
    command = { words: [], redirects: [], heredocs: [] };
  };
  // Reads each pending heredoc body from index i; returns the index after them.
  const skipBodies = (i) => {
    while (heredocs.length) {
      const heredoc = heredocs.shift();
      const lines = [];
      for (;;) {
        const end = text.indexOf('\n', i);
        const line = text.slice(i, end === -1 ? text.length : end);
        i = end === -1 ? text.length : end + 1;
        if ((heredoc.tabs ? line.replace(/^\t+/, '') : line) === heredoc.delimiter) break;
        lines.push(line);
        if (end === -1) {
          problems.add('a heredoc is not closed');
          break;
        }
      }
      heredoc.body = lines.join('\n');
    }
    return i;
  };
  // Reads a heredoc operator's delimiter from index i (after <<); returns
  // the index after it.
  const readHeredoc = (i, into) => {
    const tabs = text[i] === '-';
    if (tabs) i += 1;
    while (text[i] === ' ' || text[i] === '\t') i += 1;
    const match = text.slice(i).match(/^(?:'([^']*)'|"([^"]*)"|(\\)?([^\s;&|<>()]+))/);
    if (!match) {
      problems.add('a heredoc has no delimiter');
      return i;
    }
    // A quote inside the word quotes the delimiter and goes from it: E'F' is EF.
    const heredoc = { delimiter: match[1] ?? match[2] ?? match[4].replace(/['"\\]/g, ''), quoted: match[1] !== undefined || match[2] !== undefined || match[3] !== undefined || /['"\\]/.test(match[4] ?? ''), tabs, body: null };
    heredocs.push(heredoc);
    into?.push(heredoc);
    return i + match[0].length;
  };
  // The index after a $'...' string that starts at index i (at the $).
  const skipAnsi = (i) => {
    i += 2;
    while (i < text.length && text[i] !== "'") i += text[i] === '\\' ? 2 : 1;
    if (i >= text.length) problems.add('a quote is not closed');
    return i + 1;
  };
  // Skips a $( ... ), $(( ... )) or backtick span from index i (after its
  // opening); returns the index after it.
  const skipSubstitution = (i, close, arithmetic = false) => {
    let depth = arithmetic ? 2 : 1;
    while (i < text.length && depth > 0) {
      const c = text[i];
      if (c === '\\') i += 2;
      else if (c === "'" && close === ')') i = text.indexOf("'", i + 1) + 1 || text.length;
      else if (c === '"' && close === ')') i = skipDouble(i + 1);
      else if (close === ')' && c === '(') {
        depth += 1;
        i += 1;
      } else if (close === ')' && !arithmetic && text.startsWith('<<<', i)) i += 3;
      else if (close === ')' && !arithmetic && text.startsWith('<<', i)) i = readHeredoc(i + 2, null);
      else if (c === '\n' && heredocs.length) i = skipBodies(i + 1);
      else if (c === close) {
        depth -= 1;
        i += 1;
      } else i += 1;
    }
    if (depth > 0) problems.add('a substitution is not closed');
    return i;
  };
  // Skips a double-quoted string from just after its opening quote.
  const skipDouble = (i) => {
    while (i < text.length && text[i] !== '"') {
      if (text[i] === '\\') i += 2;
      else if (text.startsWith('$((', i)) i = skipSubstitution(i + 3, ')', true);
      else if (text.startsWith('$(', i)) i = skipSubstitution(i + 2, ')');
      else if (text[i] === '`') i = skipSubstitution(i + 1, '`');
      else i += 1;
    }
    if (i >= text.length) problems.add('a quote is not closed');
    return i + 1;
  };
  const add = (part, partShape) => {
    value += part;
    shape += partShape;
    inWord = true;
  };

  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '\n') {
      endCommand();
      i = skipBodies(i + 1);
    } else if (c === ' ' || c === '\t') {
      endWord();
      i += 1;
    } else if (c === '#' && !inWord) {
      const end = text.indexOf('\n', i);
      i = end === -1 ? text.length : end;
    } else if (c === '\\' && text[i + 1] === '\n') i += 2;
    else if (c === '\\') {
      const next = text[i + 1] ?? '';
      add(next, QUOTED.repeat(next.length));
      i += 2;
    } else if (text.startsWith('<<<', i)) {
      endWord();
      hereString = true;
      i += 3;
    } else if (text.startsWith('<<', i)) {
      endWord();
      i = readHeredoc(i + 2, command.heredocs);
    } else if (c === '<' || c === '>' || (c === '&' && text[i + 1] === '>') || (/\d/.test(c) && !inWord && /^\d+[<>]/.test(text.slice(i)))) {
      // A redirection: its operator, and its target word unless it only
      // copies or closes a file descriptor (2>&1, >&-).
      const op = text.slice(i).match(/^(?:\d*|&)(?:>>|<>|>\||>&|<&|>|<)(?:\d+-?|-)?/)[0];
      endWord();
      i += op.length;
      const copy = /&(?:\d+-?|-)$/.test(op);
      const entry = { op, target: null, copy };
      command.redirects.push(entry);
      redirect = copy ? null : entry;
    } else if (';&|()'.includes(c)) {
      endCommand();
      i += text[i + 1] === c && (c === '&' || c === '|') ? 2 : 1;
    } else if (c === "'") {
      const end = text.indexOf("'", i + 1);
      if (end === -1) problems.add('a quote is not closed');
      const part = text.slice(i + 1, end === -1 ? text.length : end);
      add(part, BOUNDARY + QUOTED.repeat(part.length) + BOUNDARY);
      i = end === -1 ? text.length : end + 1;
    } else if (text.startsWith("$'", i)) {
      const end = skipAnsi(i);
      const part = text.slice(i + 2, end - 1);
      add(part, ANSI.repeat(Math.max(part.length, 1)));
      i = end;
    } else if (c === '"') {
      const end = skipDouble(i + 1);
      const part = text.slice(i + 1, end - 1);
      add(part, BOUNDARY + doubleShape(part) + BOUNDARY);
      i = end;
    } else if (text.startsWith('$((', i)) {
      const end = skipSubstitution(i + 3, ')', true);
      add(text.slice(i, end), text.slice(i, end));
      i = end;
    } else if (text.startsWith('$(', i)) {
      const end = skipSubstitution(i + 2, ')');
      add(text.slice(i, end), text.slice(i, end));
      i = end;
    } else if (c === '`') {
      const end = skipSubstitution(i + 1, '`');
      add(text.slice(i, end), text.slice(i, end));
      i = end;
    } else {
      add(c, c);
      i += 1;
    }
  }
  endCommand();
  return { commands, problems: [...problems] };
};

// Each command as a list of its word values, with the redirections and
// their targets left out: what guard-git.mjs reads.
export const commandsOf = (text) => parseCommands(text).commands.map(({ words }) => words.map(({ value }) => value)).filter((words) => words.length);

// Checks a commit message by the rules of the committer skill, so that a
// message on any model meets them. The lists are in message-lint.json, to
// tune without a code change. It calls no git, so it runs in a sandbox too.
//
//   node message-lint.mjs <message file>               all the rules
//   node message-lint.mjs <message file> --guideline   the project's own commit
//                                                      guideline sets the format,
//                                                      emojis too: only the rules
//                                                      on vague and filler words
//   ... --request <request.json>                       the message ends with the
//                                                      request's params.trailers,
//                                                      and has no other attribution
//
// Prints each problem on one line and exits 1, or exits 0 when there is none.
// Wrong arguments exit 2. It skips what `git commit --cleanup=strip` drops:
// comment lines, and the diff below the scissors line of `git commit -v`. It
// also skips a merge, revert, fixup, squash or amend header that git writes.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RULES = JSON.parse(readFileSync(new URL('./message-lint.json', import.meta.url), 'utf8'));
const SCISSORS = /^# -+ >8 -+$/m;
const GIT_HEADER = /^(?:Merge (?:branch|branches|remote-tracking branch|tag|commit|pull request) |Revert "|fixup! |squash! |amend! )/;
// The suffixes that the committer skill allows, then the number that a squash merge on GitHub adds.
const SUFFIX = /(?: \[[A-Z][A-Z0-9]*-\d+\])?(?: \[skip-changelog\])?(?: \(#\d+\))?$/;
const HEADER = /^([a-z]+)(?:\(([^)]*)\))?(!)?: (.+)$/;
const SCOPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TRAILER = /^(?:[A-Za-z][\w-]*|BREAKING CHANGE): .+$/;
const LINK = /\bhttps?:\/\/\S+/;
// A pictograph shown as an emoji, not a text symbol such as ™ or ↔.
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}️/u;
// An attribution line: who wrote the change, or with what tool.
const ATTRIBUTION = /^co-authored-by:|^\W*generated with/i;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FILLER = new RegExp(`\\b(?:${RULES.filler.map(escape).join('|')})\\b`, 'i');

// Code in backticks holds names, not wording.
const prose = (line) => line.replace(/`[^`]*`/g, '``');

// The trailers are the last paragraph of the body when each of its lines is
// one, as git reads them.
const trailerLines = (lines) => {
  let start = lines.length;
  while (start > 1 && lines[start - 1].trim()) start -= 1;
  const block = lines.slice(start);
  return start > 1 && block.length && block.every((line) => TRAILER.test(line)) ? new Set(block.map((_, i) => start + i)) : new Set();
};

// "Updated files" and "fixed the bugs" are as vague as "update files" and "fix bugs".
const vagueForms = (subject) => {
  const words = subject.toLowerCase().replace(/[^a-z ]/g, '').split(/\s+/).filter((word) => word && !['the', 'a', 'an', 'some'].includes(word));
  const rest = words.slice(1).join(' ');
  return [words[0], words[0]?.replace(/e?d$/, ''), words[0]?.replace(/d$/, '')].map((first) => `${first} ${rest}`.trim());
};

export const lint = (text, { guideline = false, trailers: required } = {}) => {
  const lines = text
    .replace(/\r\n/g, '\n')
    .split(SCISSORS)[0]
    .split('\n')
    .filter((line) => !line.startsWith('#'));
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  const header = lines[0] ?? '';
  if (!header.trim()) return ['header: the message is empty.'];
  if (GIT_HEADER.test(header)) return [];
  const trailers = trailerLines(lines);
  const problems = [];

  const parsed = header.replace(SUFFIX, '').match(HEADER);
  const subject = parsed ? parsed[4] : header.replace(SUFFIX, '');
  if (!guideline) {
    if (!parsed) problems.push('header: write it as <type>(<scope>): <subject>, as Conventional Commits.');
    else {
      const [, type, scope] = parsed;
      if (!RULES.types.includes(type)) problems.push(`type: "${type}" is not one of ${RULES.types.join(', ')}.`);
      if (scope !== undefined && !SCOPE.test(scope)) problems.push(`scope: "${scope}" is not one kebab-case scope.`);
    }
    const written = header.replace(/ \(#\d+\)$/, '');
    if (written.length > RULES.maxHeader) problems.push(`header: ${written.length} characters; the limit is ${RULES.maxHeader}.`);
    if (/^[A-Z][a-z]/.test(subject)) problems.push('subject: start with a lowercase letter.');
    if (/\.$/.test(subject)) problems.push('subject: remove the period at the end.');
    const first = subject.split(/\s/)[0].toLowerCase();
    if (/^[a-z]+(?:ed|ing)$/.test(first) && !RULES.imperativeExceptions.includes(first))
      problems.push(`subject: "${first}" is not the imperative; write the verb as an instruction ("add", not "added" or "adding").`);
    else if (RULES.pastIrregular.includes(first)) problems.push(`subject: "${first}" is not the imperative; write the verb as an instruction.`);
    if (lines.length > 1 && lines[1].trim()) problems.push('body: leave one blank line after the header.');
    lines.forEach((line, index) => {
      if (index && line.length > RULES.maxBodyLine && !LINK.test(line) && !trailers.has(index) && /\s/.test(line.trim()))
        problems.push(`body line ${index + 1}: ${line.length} characters; wrap at ${RULES.maxBodyLine}.`);
    });
  }

  if (vagueForms(subject).some((form) => RULES.vagueSubjects.includes(form))) problems.push(`subject: "${subject}" is too vague; say what changes and where.`);
  // A trailer or a line with a link is a reference, such as the attribution
  // line that a session adds, not wording.
  lines.forEach((line, index) => {
    if (trailers.has(index) || (index && LINK.test(line))) return;
    const where = index ? `body line ${index + 1}` : 'header';
    const text = prose(line);
    const word = text.match(FILLER)?.[0];
    if (word) problems.push(`${where}: "${word}" is filler; say what it does instead.`);
    if (!guideline && EMOJI.test(text)) problems.push(`${where}: remove the emoji.`);
  });
  if (required) {
    const written = lines.slice(1).map((line) => line.trim());
    for (const trailer of required) if (!written.includes(trailer.trim())) problems.push(`trailer: add "${trailer}", as the request gives it.`);
    for (const line of written) if (ATTRIBUTION.test(line) && !required.some((trailer) => trailer.trim() === line))
      problems.push(`trailer: remove "${line}"; the request gives the only attribution.`);
  }
  return problems;
};

// The real path on both sides: the plugin can sit below a symbolic link,
// such as /tmp or /var on macOS.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const guideline = args.includes('--guideline');
  const at = args.indexOf('--request');
  const files = args.filter((arg, index) => arg !== '--guideline' && (at === -1 || (index !== at && index !== at + 1)));
  if (files.length !== 1 || (at !== -1 && !args[at + 1])) {
    console.error('usage: node message-lint.mjs <message file> [--guideline] [--request <request.json>]');
    process.exit(2);
  }
  let trailers;
  if (at !== -1) {
    try {
      trailers = JSON.parse(readFileSync(args[at + 1], 'utf8')).params?.trailers ?? [];
    } catch (error) {
      console.error(`message-lint: cannot read the request ${args[at + 1]} (${error.code ?? error.message}).`);
      process.exit(2);
    }
  }
  let text;
  try {
    text = readFileSync(files[0], 'utf8');
  } catch (error) {
    console.error(`message-lint: cannot read ${files[0]} (${error.code}).`);
    process.exit(2);
  }
  const problems = lint(text, { guideline, trailers });
  for (const problem of problems) console.error(`message-lint: ${problem}`);
  process.exit(problems.length ? 1 : 0);
}

// Checks a commit message by the rules of the commit skill, so that a
// message on any model meets them. The lists are in message-lint.json, to
// tune without a code change. It calls no git, so it runs in a sandbox too.
//
//   node message-lint.mjs <message file>               all the rules
//   node message-lint.mjs <message file> --guideline   the project's own commit
//                                                      guideline sets the format,
//                                                      emojis too: only the rules
//                                                      on vague and filler words
//
// Prints each problem on one line and exits 1, or exits 0 when there is none.
// Wrong arguments exit 2. It also works as a commit-msg hook, which gets the
// message file before git drops its comment lines and the diff below the
// scissors line of `git commit -v`: neither is checked. Nor is a merge,
// revert, fixup or squash header that git writes.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RULES = JSON.parse(readFileSync(new URL('./message-lint.json', import.meta.url), 'utf8'));
const SCISSORS = /^# -+ >8 -+$/m;
const GIT_HEADER = /^(Merge |Revert "|fixup! |squash! |amend! )/;
// The suffixes that the commit skill allows, then the number that a squash merge on GitHub adds.
const SUFFIX = /(?: \[[A-Z][A-Z0-9]*-\d+\])?(?: \[skip-changelog\])?(?: \(#\d+\))?$/;
const HEADER = /^([a-z]+)(?:\(([^)]*)\))?(!)?: (.+)$/;
const SCOPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TRAILER = /^[A-Za-z][\w-]*: .+$/;
const LINK = /\bhttps?:\/\/\S+/;
const EMOJI = /\p{Extended_Pictographic}/u;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FILLER = new RegExp(`\\b(?:${RULES.filler.map(escape).join('|')})\\b`, 'i');

// The text that a reader sees: no comment lines, which git drops, and no
// code in backticks, whose words are names, not wording.
const prose = (line) => line.replace(/`[^`]*`/g, '``');

export const lint = (text, { guideline = false } = {}) => {
  const lines = text
    .replace(/\r\n/g, '\n')
    .split(SCISSORS)[0]
    .split('\n')
    .filter((line) => !line.startsWith('#'));
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  const header = lines[0] ?? '';
  if (!header.trim()) return ['header: the message is empty.'];
  if (GIT_HEADER.test(header)) return [];
  const body = lines.slice(1);
  const problems = [];

  const parsed = header.replace(SUFFIX, '').match(HEADER);
  const subject = parsed ? parsed[4] : header;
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
    if (body.length && body[0].trim()) problems.push('body: leave one blank line after the header.');
    body.forEach((line, index) => {
      if (line.length > RULES.maxBodyLine && !LINK.test(line) && !TRAILER.test(line) && /\s/.test(line.trim()))
        problems.push(`body line ${index + 2}: ${line.length} characters; wrap at ${RULES.maxBodyLine}.`);
    });
  }

  // "Updated files" and "fixed bugs" are as vague as their imperatives.
  const normalised = subject.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  const forms = [normalised, normalised.replace(/^(\w+?)e?d\b/, '$1'), normalised.replace(/^(\w+?)d\b/, '$1')];
  if (forms.some((form) => RULES.vagueSubjects.includes(form))) problems.push(`subject: "${subject}" is too vague; say what changes and where.`);
  // A trailer or a line with a link is a reference, such as the
  // attribution line that a session adds, not wording.
  [header, ...body].forEach((line, index) => {
    if (index > 0 && (TRAILER.test(line) || LINK.test(line))) return;
    const where = index ? `body line ${index + 1}` : 'header';
    const text = prose(line);
    const word = text.match(FILLER)?.[0];
    if (word) problems.push(`${where}: "${word}" is filler; say what it does instead.`);
    if (!guideline && EMOJI.test(text)) problems.push(`${where}: remove the emoji.`);
  });
  return problems;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const guideline = args.includes('--guideline');
  const files = args.filter((arg) => arg !== '--guideline');
  if (files.length !== 1) {
    console.error('usage: node message-lint.mjs <message file> [--guideline]');
    process.exit(2);
  }
  let text;
  try {
    text = readFileSync(files[0], 'utf8');
  } catch (error) {
    console.error(`message-lint: cannot read ${files[0]} (${error.code}).`);
    process.exit(2);
  }
  const problems = lint(text, { guideline });
  for (const problem of problems) console.error(`message-lint: ${problem}`);
  process.exit(problems.length ? 1 : 0);
}

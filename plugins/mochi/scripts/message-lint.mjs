// Checks a commit message, a pull request title or a pull request body by
// the rules of the committer and pr-writer skills, so that a message on any
// model meets them. The lists are in message-lint.json, to tune without a
// code change. It calls no git, so it runs in a sandbox too.
//
//   node message-lint.mjs <message file>               all the rules
//   node message-lint.mjs <message file> --guideline   the project's own commit
//                                                      guideline sets the format,
//                                                      emojis too: only the rules
//                                                      on vague and filler words
//   ... --request <request.json>                       the message ends with the
//                                                      request's params.trailers,
//                                                      and has no other attribution
//   node message-lint.mjs --title <file> [--request <request.json>]
//                                                      a pull request title: one
//                                                      line, the header rules, and
//                                                      the request's params.ticket
//   node message-lint.mjs --body <file> [--request <request.json>]
//                                                      a pull request body: the
//                                                      wording rules, the sections of
//                                                      params.template, and the kit's
//                                                      footer as the only attribution
//
// Prints each problem on one line and exits 1, or exits 0 when there is none.
// Wrong arguments exit 2. It skips what `git commit --cleanup=strip` drops:
// comment lines, and the diff below the scissors line of `git commit -v`. It
// also skips a merge, revert, fixup, squash or amend header that git writes.
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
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

// A pull request title is the header of the squash commit: one line, by the
// header rules. With a ticket, the title names it.
export const lintTitle = (text, { ticket } = {}) => {
  const lines = text.replace(/\r\n/g, '\n').split('\n').filter((line) => line.trim());
  if (!lines.length) return ['title: the title is empty.'];
  const problems = lint(lines[0]).map((problem) => problem.replace(/^header:/, 'title:'));
  if (lines.length > 1) problems.push('title: write the title on one line.');
  if (ticket && !lines[0].includes(`[${ticket}]`)) problems.push(`title: add " [${ticket}]" at the end, as the request gives it.`);
  return problems;
};

const KIT_TEMPLATE = fileURLToPath(new URL('../skills/pr/assets/pr-body.md', import.meta.url));
// One quantifier each, so that no line can make them backtrack.
const HEADING = /^#{1,3} +\S/;
const LIST = /^\s*(?:[-*+]|\d+[.)])\s/;
const TABLE = /^\s*\|/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const FENCE = /^\s*(?:```|~~~)/;
// Prose in angle brackets, as the kit's template writes a placeholder; not
// an HTML tag such as <details>, and not a comment.
const PLACEHOLDER = /^<(?!!--)[^>]+>$/;
// The text of a heading, without its # marks before and after.
const headingText = (line) => line.trim().replace(/^#+/, '').replace(/#+$/, '').trim();
// An HTML tag such as <details> or <img src="x" alt="the cart">: a name,
// then each attribute read by a sticky regex in a loop, instead of one
// regex with a repeated group that could backtrack.
const TAG_NAME = /[a-z][a-z0-9-]*/y;
const ATTRIBUTE = /\s+[a-z-]+(?:=(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/y;
const isHtmlTag = (line) => {
  if (!line.startsWith('<') || !line.endsWith('>')) return false;
  let inner = line.slice(1, -1);
  if (inner.startsWith('/')) inner = inner.slice(1);
  if (inner.endsWith('/')) inner = inner.slice(0, -1);
  inner = inner.trimEnd();
  TAG_NAME.lastIndex = 0;
  if (!TAG_NAME.test(inner)) return false;
  let at = TAG_NAME.lastIndex;
  while (at < inner.length) {
    ATTRIBUTE.lastIndex = at;
    if (!ATTRIBUTE.test(inner)) return false;
    at = ATTRIBUTE.lastIndex;
  }
  return true;
};
const headingsOf = (lines) => {
  const found = [];
  let fenced = false;
  for (const line of lines) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced && HEADING.test(line)) found.push(headingText(line));
  }
  return found;
};
// URLs, image references and code hold names and paths, not wording; the
// text of a link is still prose.
const bodyProse = (line) =>
  prose(line)
    .replace(/!\[[^\]]*\]\((?:<[^>]*>|[^<)][^)]*)?\)/g, '')
    .replace(/\[([^\]]*)\]\((?:<[^>]*>|[^<)][^)]*)?\)/g, '$1')
    .replace(/\bhttps?:\/\/\S+/g, '');

// A pull request body: the wording rules of a commit body, the sections of
// its template, each paragraph on one line (GitHub shows each newline), and
// the 🍁 footer of the kit's pr-body.md as its last line and its only
// attribution, whichever template the body fills.
export const lintBody = (text, { template = KIT_TEMPLATE, images = false } = {}) => {
  const footer = readFileSync(KIT_TEMPLATE, 'utf8').split('\n').filter((line) => ATTRIBUTION.test(line.trim())).at(-1)?.trim();
  const templateLines = readFileSync(template, 'utf8').split('\n');
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  if (!lines.some((line) => line.trim())) return ['body: the body is empty.'];
  const problems = [];

  const allowed = new Set(headingsOf(templateLines));
  const written = headingsOf(lines);
  for (const heading of allowed) if (heading !== 'Screenshots' && !written.includes(heading)) problems.push(`section: add the "${heading}" section of the template.`);
  if (images && allowed.has('Screenshots') && !written.includes('Screenshots')) problems.push('section: add the "Screenshots" section of the template.');
  for (const heading of written) {
    if (!allowed.has(heading)) problems.push(`section: remove "${heading}"; the template has no such section.`);
    else if (heading === 'Screenshots' && !images) problems.push('section: remove "Screenshots"; the request gives no images.');
  }
  const placeholders = new Set(templateLines.map((line) => line.trim()).filter((line) => PLACEHOLDER.test(line) && !isHtmlTag(line)));
  // The template's own lines, such as a heading or a checklist item, are the
  // project's wording, not the writer's.
  const given = new Set(templateLines.map((line) => line.trim()).filter(Boolean));

  let fenced = false;
  let previous = '';
  lines.forEach((line, index) => {
    const where = `body line ${index + 1}`;
    const trimmed = line.trim();
    if (FENCE.test(line)) {
      fenced = !fenced;
      previous = '';
      return;
    }
    if (fenced) return;
    if (placeholders.has(trimmed)) problems.push(`${where}: replace the template's placeholder with the text.`);
    if (ATTRIBUTION.test(trimmed)) {
      if (trimmed !== footer) problems.push(`${where}: remove "${trimmed}"; the body's only attribution is the kit's footer.`);
      previous = '';
      return;
    }
    const plain = trimmed && !HEADING.test(trimmed) && !TABLE.test(line) && !RULE.test(line) && !LIST.test(line) && !trimmed.startsWith('<');
    if (plain && previous) problems.push(`${where}: it goes on with the paragraph of line ${index}; write each paragraph on one line.`);
    previous = plain || LIST.test(line) ? trimmed : '';
    if (given.has(trimmed)) return;
    const words = bodyProse(line);
    const word = words.match(FILLER)?.[0];
    if (word) problems.push(`${where}: "${word}" is filler; say what it does instead.`);
    if (EMOJI.test(words)) problems.push(`${where}: remove the emoji.`);
  });
  if (footer && lines.at(-1).trim() !== footer) problems.push(`footer: end the body with "${footer}".`);
  return problems;
};

// The real path on both sides: the plugin can sit below a symbolic link,
// such as /tmp or /var on macOS.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flags = ['--guideline', '--title', '--body'];
  const mode = args.includes('--title') ? 'title' : args.includes('--body') ? 'body' : 'commit';
  const guideline = args.includes('--guideline');
  const at = args.indexOf('--request');
  const files = args.filter((arg, index) => !flags.includes(arg) && (at === -1 || (index !== at && index !== at + 1)));
  if (files.length !== 1 || (at !== -1 && !args[at + 1]) || (args.includes('--title') && args.includes('--body')) || (guideline && mode !== 'commit')) {
    console.error('usage: node message-lint.mjs <message file> [--guideline] [--request <request.json>]\n       node message-lint.mjs --title|--body <file> [--request <request.json>]');
    process.exit(2);
  }
  let params = {};
  if (at !== -1) {
    try {
      params = JSON.parse(readFileSync(args[at + 1], 'utf8')).params ?? {};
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
  let problems;
  if (mode === 'body') {
    // A relative template is a path in the request's repository.
    const template = params.template ? resolve(at === -1 ? '.' : (JSON.parse(readFileSync(args[at + 1], 'utf8')).repo ?? '.'), params.template) : KIT_TEMPLATE;
    try {
      readFileSync(template);
    } catch (error) {
      console.error(`message-lint: cannot read the template ${template} (${error.code}).`);
      process.exit(2);
    }
    problems = lintBody(text, { template, images: Boolean(params.images) });
  } else problems = mode === 'title' ? lintTitle(text, { ticket: params.ticket }) : lint(text, { guideline, trailers: at === -1 ? undefined : (params.trailers ?? []) });
  for (const problem of problems) console.error(`message-lint: ${problem}`);
  process.exit(problems.length ? 1 : 0);
}

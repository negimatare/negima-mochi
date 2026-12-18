// The size of a plan: the facts from which build and plan decide whether to
// suggest /mochi:split, so that the thresholds live in one place.
//
//   node plan-size.mjs <plan>
//
// Prints JSON. A split index (no `## Slices`, a numbered list of `.mochi/plans/`
// parts) gives { kind: "index", parts }. A plan, or a part (a `Part <n> of
// <total> of …` line under its title), gives { kind, slices, lines, ships,
// split, reasons, ask }:
//
// - slices: the numbered items of `## Slices`; lines: the sum of their
//   `(~<n> lines)`.
// - ships: the text of the `- Ships:` line of `## Risks and open questions`,
//   or null when the plan has none (a plan written before the line).
// - split: true for more than 6 slices, more than 400 lines, or a Ships line
//   that is not "together" (any letter case, with a final period or not):
//   "together, except slice 3 …" names an order. reasons names each, as
//   `slices`, `lines` and `ships`.
// - ask: "ships" when ships is null and nothing else splits the plan, so that
//   the caller asks the user once and writes the answer into the plan; else
//   null.
//
// Exits 1 with the reason for a file that cannot be read, or a plan or part
// with no `## Slices`. Wrong arguments exit 2.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MAX_SLICES = 6;
const MAX_LINES = 400;
const TOGETHER = /^together\.?$/i;

const section = (text, name) => {
  const match = text.match(new RegExp(`^## ${name}[ \\t]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
  return match ? match[1] : null;
};

const listItems = (body, marker) => {
  const found = [];
  let open = false;
  for (const line of body.split('\n')) {
    if (marker.test(line)) {
      found.push(line);
      open = true;
    } else if (open && /^\s+\S/.test(line)) found[found.length - 1] += ` ${line.trim()}`;
    else if (line.trim()) open = false;
  }
  return found;
};

export const planSize = (text) => {
  text = text.replace(/\r\n/g, '\n');
  const slicesBody = section(text, 'Slices');
  if (slicesBody === null) {
    // An index written before the state folder moved lists its parts under
    // .plans/: they are under .mochi/plans/ now.
    const parts = [...text.matchAll(/^\d+\.[ \t]+((?:\.mochi\/plans|\.plans)\/\S+\.md)/gm)].map((match) => match[1].replace(/^\.plans\//, '.mochi/plans/'));
    if (parts.length) return { kind: 'index', parts };
    throw new Error('it has no ## Slices section');
  }
  const head = text.slice(0, text.search(/^## /m));
  const kind = /^Part \d+ of \d+ of /m.test(head) ? 'part' : 'plan';
  const slices = listItems(slicesBody, /^\d+\.\s/);
  const estimates = slices.map((slice) => slice.match(/\(~(\d+) lines\)/)?.[1]).filter(Boolean);
  const lines = estimates.reduce((sum, estimate) => sum + Number(estimate), 0);
  const risks = section(text, 'Risks and open questions') ?? '';
  const shipsLine = listItems(risks, /^[-*]\s/).find((item) => /^[-*]\s+(?:\*\*)?Ships:/.test(item));
  const ships = shipsLine ? shipsLine.replace(/^[-*]\s+(?:\*\*)?Ships:(?:\*\*)?\s*/, '').trim() : null;
  const reasons = [];
  if (slices.length > MAX_SLICES) reasons.push('slices');
  if (lines > MAX_LINES) reasons.push('lines');
  if (ships !== null && !TOGETHER.test(ships)) reasons.push('ships');
  return {
    kind,
    slices: slices.length,
    lines,
    ships,
    split: reasons.length > 0,
    reasons,
    ask: ships === null && reasons.length === 0 ? 'ships' : null,
  };
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [path, ...rest] = process.argv.slice(2);
  if (!path || rest.length) {
    console.error('usage: node plan-size.mjs <plan>');
    process.exit(2);
  }
  try {
    console.log(JSON.stringify(planSize(readFileSync(path, 'utf8'))));
  } catch (error) {
    console.error(`plan-size: ${path}: ${error.code === 'ENOENT' ? 'no such file' : error.message}.`);
    process.exit(1);
  }
}

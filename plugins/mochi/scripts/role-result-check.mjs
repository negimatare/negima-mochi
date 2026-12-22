// Checks a role's step folder against the role contract
// (contract/role-contract.md): request.json and result.json against their
// schemas, then against each other and the role in roles.json, with the
// outputs that roles.json asks of the verdict. The coordinator acts on
// result.json only when this check passes; a result that fails it counts as
// FAILED.
//
//   node role-result-check.mjs <step folder> [--roles <roles.json>]
//
// Prints "ok <role> <step>: <status> <verdict>" and exits 0, or prints each
// problem on one line and exits 1. Wrong arguments exit 2. It calls no git.
//
// For a finder or the security reviewer, an evidence entry of the wrong
// shape (a path with no :line, a command in path, an exit that is not a
// number, an extra key) is a warning, printed as "role-result-check: warn …",
// and the check still passes: their findings live in outputs, and one bad
// entry must not lose them. For every other role the entry is the proof of
// its verdict (a vote, a passed check), so it still fails. A DONE result
// with no evidence at all always fails. checkStep returns the warnings apart.
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './json-schema.mjs';

const CONTRACT = new URL('../contract/', import.meta.url);
const schema = (name) => JSON.parse(readFileSync(new URL(`${name}.schema.json`, CONTRACT), 'utf8'));
export const DEFAULT_ROLES = fileURLToPath(new URL('../roles.json', import.meta.url));

const readJson = (path) => {
  try {
    return [JSON.parse(readFileSync(path, 'utf8')), []];
  } catch (error) {
    return [undefined, [`${path}: ${error.code === 'ENOENT' ? 'missing' : `not valid JSON (${error.message})`}.`]];
  }
};

// The problems of a request against the role it names; none when it is valid.
export const requestProblems = (request, roles) => {
  const problems = validate(request, schema('request')).map((problem) => `request.json ${problem}`);
  if (problems.length) return problems;
  const role = roles.roles[request.role];
  if (!role) return [`request.json: no role "${request.role}" in roles.json.`];
  if (!request.step.endsWith(`-${request.role}`)) problems.push(`request.json: the step "${request.step}" does not end with the role "${request.role}".`);
  for (const field of role.inputs)
    if (!(field in request.params) && !(field in request.inputs)) problems.push(`request.json: the ${request.role} needs "${field}" in params or inputs.`);
  return problems;
};

// A schema problem inside one evidence entry: "$.evidence[3].path: …".
const EVIDENCE_ITEM = /^\$\.evidence\[\d+\]/;
// The roles whose evidence only supports findings in outputs.
const FINDING_ROLES = new Set(['finder', 'security-reviewer']);

// The problems and the warnings of a result against its request and role;
// none when it is valid.
const resultProblems = (result, request, roles) => {
  const found = validate(result, schema('result'));
  const lenient = FINDING_ROLES.has(request.role);
  const inItems = found.filter((problem) => EVIDENCE_ITEM.test(problem)).map((problem) => `result.json ${problem}`);
  const warnings = lenient ? inItems : [];
  const problems = [...found.filter((problem) => !EVIDENCE_ITEM.test(problem)).map((problem) => `result.json ${problem}`), ...(lenient ? [] : inItems)];
  if (problems.length) return { problems, warnings };
  for (const field of ['contract', 'role', 'step', 'head'])
    if (result[field] !== request[field]) problems.push(`result.json: ${field} is ${JSON.stringify(result[field])}, the request has ${JSON.stringify(request[field])}.`);
  const role = roles.roles[request.role];
  result.evidence.forEach((item, index) => {
    const command = item && typeof item === 'object' && 'command' in item && 'exit' in item && !('path' in item);
    const path = item && typeof item === 'object' && 'path' in item && !('command' in item) && !('exit' in item);
    const known = warnings.some((warning) => warning.startsWith(`result.json $.evidence[${index}]`));
    if (!command && !path && !known) (lenient ? warnings : problems).push(`result.json evidence[${index}]: give a command with its exit, or a path:line.`);
  });
  if (result.status === 'DONE') {
    if (!role?.verdicts.includes(result.verdict)) problems.push(`result.json: the verdict ${JSON.stringify(result.verdict)} is not one of ${role?.verdicts.join(', ')}.`);
    if (!result.evidence.length) problems.push('result.json: a DONE result needs evidence for its verdict.');
    const missing = (role?.outputs?.[result.verdict] ?? []).filter((field) => !(field in result.outputs));
    if (missing.length) problems.push(`result.json: the verdict ${result.verdict} needs ${missing.map((field) => `"${field}"`).join(', ')} in outputs.`);
  } else if (result.verdict !== null) problems.push(`result.json: a ${result.status} result has no verdict (null).`);
  if (result.status === 'NEEDS-INFO' && !result.questions.length) problems.push('result.json: a NEEDS-INFO result needs its questions.');
  if (result.status === 'ESCALATE' && !result.escalation) problems.push('result.json: an ESCALATE result needs its escalation.');
  if (result.status !== 'ESCALATE' && result.escalation) problems.push(`result.json: a ${result.status} result has no escalation (null).`);
  return { problems, warnings };
};

export const checkStep = (folder, rolesPath = DEFAULT_ROLES) => {
  const [roles, rolesProblems] = readJson(rolesPath);
  if (rolesProblems.length) return { problems: rolesProblems };
  const [request, requestRead] = readJson(join(folder, 'request.json'));
  if (requestRead.length) return { problems: requestRead };
  const inRequest = requestProblems(request, roles);
  if (inRequest.length) return { problems: inRequest };
  const [result, resultRead] = readJson(join(folder, 'result.json'));
  if (resultRead.length) return { problems: resultRead };
  return { ...resultProblems(result, request, roles), result };
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--roles');
  const rolesPath = at === -1 ? DEFAULT_ROLES : args[at + 1];
  const folders = at === -1 ? args : args.filter((_, index) => index !== at && index !== at + 1);
  if (folders.length !== 1 || !rolesPath) {
    console.error('usage: node role-result-check.mjs <step folder> [--roles <roles.json>]');
    process.exit(2);
  }
  const { problems, warnings = [], result } = checkStep(folders[0], rolesPath);
  for (const warning of warnings) console.error(`role-result-check: warn ${warning}`);
  if (problems.length) {
    for (const problem of problems) console.error(`role-result-check: ${problem}`);
    process.exit(1);
  }
  console.log(`ok ${result.role} ${result.step}: ${result.status}${result.verdict ? ` ${result.verdict}` : ''}`);
}

// The user's review and build settings (the plugin options review_depth,
// review_models, review_agents and build_model), read from script arguments
// that the skill text fills
// from ${user_config.*}. A value that is missing, empty, unknown or a
// placeholder that was not filled in takes the cheap default, never a more
// expensive one. select-reviewers.mjs and findings-file.mjs both map the
// models through this module, so that a vote uses the tier of its round.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROLES_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../roles.json');

export const DEPTHS = ['quick', 'standard', 'deep'];
export const TIERS = ['cheap', 'balanced', 'thorough'];
export const AGENTS = { min: 3, max: 40 };
export const DEFAULTS = { ceiling: 'standard', models: 'cheap', agents: 12, build: 'cheap' };

const OPTION = { ceiling: 'review_depth', models: 'review_models', agents: 'review_agents', build: 'build_model' };
const notGiven = (raw) => raw === undefined || raw === null || String(raw).trim() === '' || /^\$\{user_config\.[A-Za-z0-9_]+\}$/.test(String(raw).trim());

// One setting: { value, from }, with from "option" for a value that was
// given and is valid, "default" for none, and "default (got "<x>")" for a
// value that is not valid.
export const readSetting = (kind, raw) => {
  if (!(kind in DEFAULTS)) throw new Error(`unknown setting ${kind}`);
  if (notGiven(raw)) return { value: DEFAULTS[kind], from: 'default' };
  const text = String(raw).trim();
  if (kind === 'agents') {
    const number = /^\d+(\.0+)?$/.test(text) ? Number(text) : NaN;
    if (Number.isInteger(number) && number >= AGENTS.min && number <= AGENTS.max) return { value: number, from: 'option' };
  } else if ((kind === 'ceiling' ? DEPTHS : TIERS).includes(text)) return { value: text, from: 'option' };
  return { value: DEFAULTS[kind], from: `default (got ${JSON.stringify(text)} for ${OPTION[kind]})` };
};

export const deeper = (a, b) => DEPTHS.indexOf(a) > DEPTHS.indexOf(b);

const MODELS = ['haiku', 'sonnet', 'opus'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const rank = (spec) => {
  const [model, effort] = spec.split('/');
  return [MODELS.indexOf(model), EFFORTS.indexOf(effort)];
};
const above = (a, b) => {
  const [ra, rb] = [rank(a), rank(b)];
  return ra[0] > rb[0] || (ra[0] === rb[0] && ra[1] > rb[1]);
};

let roles;
const ladderOf = (role) => {
  roles ??= JSON.parse(readFileSync(ROLES_FILE, 'utf8')).roles;
  return roles[role]?.ladder ?? [];
};

// A "<model>/<effort>" spec of a review role, mapped through a tier:
// - cheap: a finder or verifier runs on Sonnet at the same effort, xhigh and
//   max lowered to high; the security reviewer keeps its spec;
// - balanced: the spec as it is (review-presets.json and roles.json);
// - thorough: one step up the role's roles.json ladder. A spec at the top
//   stays; one that is not on the ladder goes to the lowest step above it,
//   and one above the whole ladder stays as it is.
export const mapSpec = (spec, role, tier) => {
  if (tier === 'balanced') return spec;
  if (tier === 'cheap') {
    if (role === 'security-reviewer') return spec;
    const effort = spec.split('/')[1];
    return `sonnet/${effort === 'xhigh' || effort === 'max' ? 'high' : effort}`;
  }
  const ladder = ladderOf(role);
  const at = ladder.indexOf(spec);
  if (at !== -1) return ladder[Math.min(at + 1, ladder.length - 1)];
  return ladder.find((step) => above(step, spec)) ?? spec;
};

// The builder's "<model>/<effort>" for a build_model tier: cheap runs it on
// Sonnet at high, balanced on its roles.json spec, thorough one step up its
// ladder.
export const builderSpec = (tier) => {
  roles ??= JSON.parse(readFileSync(ROLES_FILE, 'utf8')).roles;
  const { model, effort } = roles.builder;
  if (tier === 'cheap') return 'sonnet/high';
  return tier === 'thorough' ? mapSpec(`${model}/${effort}`, 'builder', 'thorough') : `${model}/${effort}`;
};

// The step of a role's ladder above a spec: the next one when the spec is on
// it, else the lowest step above it; null at the top or above the ladder.
export const nextStep = (spec, role) => {
  const ladder = ladderOf(role);
  const at = ladder.indexOf(spec);
  if (at !== -1) return ladder[at + 1] ?? null;
  return ladder.find((step) => above(step, spec)) ?? null;
};

export const modelOf = (spec) => {
  const [model, effort] = spec.split('/');
  return { model, effort };
};

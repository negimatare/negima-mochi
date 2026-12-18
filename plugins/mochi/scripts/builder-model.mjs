// The model and the effort that a builder runs on, from the build_model
// plugin option, which the skill text fills in single quotes:
//
//   node builder-model.mjs '<build_model>' [--from <model>/<effort>]
//
// Prints { spec, model, effort, tier, from, next }. spec is the tier's
// (cheap: sonnet/high; balanced: roles.json's opus/medium; thorough: one step
// up the builder's ladder). With --from, the spec that just escalated, spec
// is that spec's next step instead, for a retry one step up. next is the step
// above spec, null at the top of the ladder. A value that is missing, empty,
// unknown or not filled in takes cheap, and from says so. Exit 2 on a --from
// that is not <model>/<effort>, or that is already at the top.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { builderSpec, modelOf, nextStep, readSetting } from '../skills/review/scripts/review-settings.mjs';

export const builderModel = (raw, from = null) => {
  const tier = readSetting('build', raw);
  let spec = builderSpec(tier.value);
  if (from !== null) {
    if (!/^[a-z]+\/[a-z]+$/.test(from)) throw new Error(`--from ${from}: give <model>/<effort>, for example sonnet/high`);
    spec = nextStep(from, 'builder');
    if (spec === null) throw new Error(`--from ${from} is at the top of the builder's ladder: there is no step up`);
  }
  return { spec, ...modelOf(spec), tier: tier.value, from: tier.from, next: nextStep(spec, 'builder') };
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--from');
  const from = at === -1 ? null : (args[at + 1] ?? '');
  const raw = args.filter((_, index) => at === -1 || (index !== at && index !== at + 1))[0];
  try {
    console.log(JSON.stringify(builderModel(raw, from)));
  } catch (error) {
    console.error(`builder-model: ${error.message}`);
    process.exit(2);
  }
}

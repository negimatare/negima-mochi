// The builder's model from the build_model option: the tiers, a bad value,
// and the retry chain one step up the ladder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { builderModel } from '../plugins/mochi/scripts/builder-model.mjs';
import { readSetting } from '../plugins/mochi/skills/review/scripts/review-settings.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/scripts/builder-model.mjs', import.meta.url));

test('each tier gives its spec, its model and effort, and the next step of the ladder', () => {
  assert.deepEqual(builderModel('cheap'), { spec: 'sonnet/high', model: 'sonnet', effort: 'high', tier: 'cheap', from: 'option', next: 'opus/medium' });
  assert.deepEqual(builderModel('balanced'), { spec: 'opus/medium', model: 'opus', effort: 'medium', tier: 'balanced', from: 'option', next: 'opus/high' });
  assert.deepEqual(builderModel('thorough'), { spec: 'opus/high', model: 'opus', effort: 'high', tier: 'thorough', from: 'option', next: 'opus/xhigh' });
});

test('a missing, empty, unknown or unfilled value takes cheap, and says so', () => {
  for (const raw of [undefined, '', '  ', '${user_config.build_model}']) assert.deepEqual([builderModel(raw).spec, builderModel(raw).from], ['sonnet/high', 'default'], String(raw));
  assert.deepEqual([builderModel('opus').spec, builderModel('opus').from], ['sonnet/high', 'default (got "opus" for build_model)']);
  assert.deepEqual(readSetting('build', 'balanced'), { value: 'balanced', from: 'option' });
});

test('--from gives the step above the spec that escalated, until the top of the ladder', () => {
  const chain = [];
  let from = builderModel('cheap').spec;
  for (;;) {
    const retry = builderModel('cheap', from);
    chain.push(retry.spec);
    if (retry.next === null) break;
    from = retry.spec;
  }
  assert.deepEqual(chain, ['opus/medium', 'opus/high', 'opus/xhigh']);
  assert.throws(() => builderModel('cheap', 'opus/xhigh'), /at the top of the builder's ladder/);
  assert.throws(() => builderModel('cheap', 'opus'), /give <model>\/<effort>/);
});

test('the script prints the JSON, and exits 2 on a --from with no step up', () => {
  const ok = spawnSync(process.execPath, [SCRIPT, 'balanced', '--from', 'opus/medium'], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout).spec, 'opus/high');
  const top = spawnSync(process.execPath, [SCRIPT, 'cheap', '--from', 'opus/xhigh'], { encoding: 'utf8' });
  assert.equal(top.status, 2);
  assert.match(top.stderr, /no step up/);
});

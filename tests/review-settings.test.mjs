import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, mapSpec, readSetting } from '../plugins/mochi/skills/review/scripts/review-settings.mjs';

const MANIFEST = JSON.parse(readFileSync(fileURLToPath(new URL('../plugins/mochi/.claude-plugin/plugin.json', import.meta.url)), 'utf8'));

test('a valid option is used as it is', () => {
  assert.deepEqual(readSetting('ceiling', 'deep'), { value: 'deep', from: 'option' });
  assert.deepEqual(readSetting('models', ' thorough\n'), { value: 'thorough', from: 'option' });
  assert.deepEqual(readSetting('agents', '20'), { value: 20, from: 'option' });
  assert.deepEqual(readSetting('agents', 3), { value: 3, from: 'option' });
});

test('a missing, empty or unfilled value takes the cheap default', () => {
  for (const raw of [undefined, '', '  ', '${user_config.review_depth}']) assert.deepEqual(readSetting('ceiling', raw), { value: 'standard', from: 'default' });
  assert.deepEqual(readSetting('models', '${user_config.review_models}'), { value: 'cheap', from: 'default' });
  assert.deepEqual(readSetting('agents', ''), { value: DEFAULTS.agents, from: 'default' });
});

test('a value that is not valid takes the default, and says what it got', () => {
  assert.deepEqual(readSetting('ceiling', 'full'), { value: 'standard', from: 'default (got "full" for review_depth)' });
  assert.equal(readSetting('models', 'opus').value, 'cheap');
  for (const raw of ['41', '2', '12.5', 'many', '-4']) assert.equal(readSetting('agents', raw).value, DEFAULTS.agents, raw);
});

test('the defaults match the plugin manifest', () => {
  const options = MANIFEST.userConfig;
  assert.equal(options.review_depth.default, DEFAULTS.ceiling);
  assert.equal(options.review_models.default, DEFAULTS.models);
  assert.equal(options.review_agents.default, DEFAULTS.agents);
  assert.deepEqual([options.review_agents.min, options.review_agents.max], [3, 40]);
});

test('cheap puts every finder and verifier on Sonnet, xhigh lowered to high, and keeps the security reviewer', () => {
  assert.equal(mapSpec('opus/medium', 'finder', 'cheap'), 'sonnet/medium');
  assert.equal(mapSpec('opus/xhigh', 'finder', 'cheap'), 'sonnet/high');
  assert.equal(mapSpec('sonnet/high', 'verifier', 'cheap'), 'sonnet/high');
  assert.equal(mapSpec('opus/high', 'security-reviewer', 'cheap'), 'opus/high');
});

test('balanced keeps each spec', () => {
  assert.equal(mapSpec('opus/medium', 'finder', 'balanced'), 'opus/medium');
});

test('thorough goes one step up the ladder, stays at its top, and sends a spec off the ladder to the lowest step above it', () => {
  // finder ladder: sonnet/high, opus/medium, opus/high, opus/xhigh
  assert.equal(mapSpec('sonnet/high', 'finder', 'thorough'), 'opus/medium');
  assert.equal(mapSpec('opus/xhigh', 'finder', 'thorough'), 'opus/xhigh');
  assert.equal(mapSpec('sonnet/medium', 'finder', 'thorough'), 'sonnet/high');
  // verifier ladder: sonnet/medium, opus/medium, opus/high. Deep's voter
  // sonnet/high is not on it: it goes up to opus/medium, not down.
  assert.equal(mapSpec('sonnet/high', 'verifier', 'thorough'), 'opus/medium');
  assert.equal(mapSpec('sonnet/medium', 'verifier', 'thorough'), 'opus/medium');
  // security ladder: opus/high, opus/xhigh
  assert.equal(mapSpec('opus/high', 'security-reviewer', 'thorough'), 'opus/xhigh');
  // above the whole ladder: unchanged
  assert.equal(mapSpec('opus/max', 'verifier', 'thorough'), 'opus/max');
});

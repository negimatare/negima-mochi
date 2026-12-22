import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { agentsSince, costLine } from '../plugins/mochi/scripts/cost-line.mjs';
import { createStep } from '../plugins/mochi/scripts/role-step.mjs';
import { sh, tempDir } from './eval-fixture.mjs';

const SCRIPT = fileURLToPath(new URL('../plugins/mochi/scripts/cost-line.mjs', import.meta.url));
const HEAD = 'a1b2c3d';
const PARAMS = {
  committer: { scope: ['src/fee.ts'], why: 'the fee' },
  'pr-writer': { template: 'pr-body.md' },
  builder: { mode: 'slice', standards: [] },
  tidier: { scope: ['src/fee.ts'], standards: [] },
  finder: { area: { name: 'TypeScript — src/', files: ['src/fee.ts'] }, standards: [] },
  verifier: { finding: 'S-1', claim: { id: 'S-1' } },
};
const at = (time) => new Date(`2026-12-18T${time}Z`);
const make = (repo, role, run, time, model = null) => {
  const { problems, folder } = createStep({ role, run, head: HEAD, base: 'main', repo, extra: { params: PARAMS[role] }, model, now: at(time) });
  assert.deepEqual(problems, []);
  return folder;
};
// Bare role IDs, unless a test asks for a pack.
const line = (repo, args, cwd = repo, pack = 'none') =>
  spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: tempDir('cost-line-home-'), MOCHI_PERSONA_PACK: pack } });

test('role-step writes spawn.json with the time and the model, and keeps the model out of the request', () => {
  const repo = tempDir('cost-line-');
  const folder = make(repo, 'finder', 'r1', '10:00:00', 'sonnet/high');
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'spawn.json'), 'utf8')), { created: '2026-12-18T10:00:00.000Z', model: 'sonnet/high' });
  assert.doesNotMatch(readFileSync(join(folder, 'request.json'), 'utf8'), /sonnet/);
  const plain = make(repo, 'committer', 'r1', '10:00:01');
  assert.equal(JSON.parse(readFileSync(join(plain, 'spawn.json'), 'utf8')).model, null);
  const bad = createStep({ role: 'finder', run: 'r1', head: HEAD, base: 'main', repo, extra: { params: PARAMS.finder }, model: 'sonnet' });
  assert.match(bad.problems[0], /give <model>\/<effort>/);
});

test('two flows in one run folder: each line counts only its own steps', () => {
  const repo = tempDir('cost-line-');
  // A build: a builder and a committer, then a pr in the same run folder.
  make(repo, 'builder', '20261218-shipping-fee', '10:00:00');
  make(repo, 'committer', '20261218-shipping-fee', '10:05:00');
  make(repo, 'pr-writer', '20261218-shipping-fee', '11:00:00');
  const runs = [join(repo, '.mochi/runs/20261218-shipping-fee')];
  // Since the build's start, every step counts (the build ended before the
  // pr ran, so its line held only its own two).
  assert.equal(costLine(agentsSince({ since: '2026-12-18T09:59:00Z', runs })), 'Agents: 3 — builder 1 (session), committer 1 (haiku/low), pr-writer 1 (haiku/medium)');
  // Since the pr's start, only the pr's step counts.
  assert.equal(line(repo, ['--since', '2026-12-18T10:59:00Z']).stdout.trim(), 'Agents: 1 — pr-writer 1 (haiku/medium)');
  // A resumed build, started after the first build's steps, counts only
  // the steps of its own session.
  make(repo, 'builder', '20261218-shipping-fee', '12:00:00');
  assert.equal(line(repo, ['--since', '2026-12-18T11:59:00Z']).stdout.trim(), 'Agents: 1 — builder 1 (session)');
});

test('a review: models from spawn.json, grouped by role, with the depth and its cap', () => {
  const repo = tempDir('cost-line-');
  make(repo, 'finder', 'shipping-fee-r1', '10:00:00', 'sonnet/high');
  make(repo, 'finder', 'shipping-fee-r1', '10:00:01', 'sonnet/medium');
  make(repo, 'finder', 'shipping-fee-r1', '10:00:02', 'sonnet/high');
  make(repo, 'verifier', 'shipping-fee-r1', '10:10:00', 'sonnet/medium');
  make(repo, 'verifier', 'shipping-fee-r2', '10:20:00', 'sonnet/medium');
  const result = line(repo, ['--since', '2026-12-18T10:00:00Z', '--depth', 'standard', '--capped', 'deep']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'Agents: 5 — finder 3 (sonnet/high 2, sonnet/medium), verifier 2 (sonnet/medium 2) · depth standard, capped from deep');
});

test('--also adds the agents with no step folder, and a flow with none says so', () => {
  const repo = tempDir('cost-line-');
  assert.equal(line(repo, ['--since', '2026-12-18T10:00:00Z']).stdout.trim(), 'Agents: none');
  const also = line(repo, ['--since', '2026-12-18T10:00:00Z', '--also', 'tidier=session', '--also', 'committer=sonnet', '--also', 'bar-raiser=opus']);
  assert.equal(also.stdout.trim(), 'Agents: 3 — tidier 1 (session), committer 1 (sonnet), bar-raiser 1 (opus)');
});

test('the run folders given narrow the count, and a step folder without spawn.json is not counted', () => {
  const repo = tempDir('cost-line-');
  make(repo, 'committer', 'fix-a', '10:00:00');
  const other = make(repo, 'committer', 'fix-b', '10:00:00');
  assert.equal(line(repo, ['--since', '2026-12-18T09:00:00Z', '.mochi/runs/fix-a']).stdout.trim(), 'Agents: 1 — committer 1 (haiku/low)');
  spawnSync('rm', [join(other, 'spawn.json')]);
  assert.equal(existsSync(join(other, 'spawn.json')), false);
  assert.equal(line(repo, ['--since', '2026-12-18T09:00:00Z']).stdout.trim(), 'Agents: 1 — committer 1 (haiku/low)');
});

test('--start prints a time that --since takes, and wrong arguments exit 2', () => {
  const repo = tempDir('cost-line-');
  const start = line(repo, ['--start']).stdout.trim();
  assert.ok(!Number.isNaN(Date.parse(start)), start);
  assert.equal(line(repo, ['--since', start]).status, 0);
  for (const args of [[], ['--since', 'yesterday'], ['--since', start, '--depth', 'full'], ['--since', start, '--also', 'finder']]) {
    const wrong = line(repo, args);
    assert.equal(wrong.status, 2, args.join(' '));
    assert.match(wrong.stderr, /^cost-line: /);
  }
});

test('run from a subfolder of the repository, it counts the steps that role-step wrote at its top', () => {
  const repo = tempDir('cost-line-');
  sh(repo, 'git init -q -b main && mkdir -p pkg/src');
  make(repo, 'committer', 'fix-a', '10:00:00');
  const sub = join(repo, 'pkg/src');
  assert.equal(line(repo, ['--since', '2026-12-18T09:00:00Z'], sub).stdout.trim(), 'Agents: 1 — committer 1 (haiku/low)');
  // --repo, as the skills give it, wins over the current folder.
  const elsewhere = tempDir('cost-line-other-');
  assert.equal(line(repo, ['--since', '2026-12-18T09:00:00Z', '--repo', repo], elsewhere).stdout.trim(), 'Agents: 1 — committer 1 (haiku/low)');
});

test("a review's fix round counts its builder, tidier and committer with the finders and verifiers", () => {
  const repo = tempDir('cost-line-');
  make(repo, 'finder', '42-r1', '10:00:00', 'sonnet/high');
  make(repo, 'verifier', '42-r1', '10:05:00', 'sonnet/medium');
  // The fix round: its own run folders, as review, tidy and commit name them.
  make(repo, 'builder', '42-r1-fix', '10:10:00');
  make(repo, 'tidier', '20261218-feat-shipping-fee', '10:15:00');
  make(repo, 'committer', '20261218-feat-shipping-fee', '10:16:00');
  make(repo, 'finder', '42-r2', '10:20:00', 'sonnet/high');
  const result = line(repo, ['--since', '2026-12-18T10:00:00Z', '--depth', 'standard']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'Agents: 6 — tidier 1 (sonnet/medium), committer 1 (haiku/low), finder 2 (sonnet/high 2), verifier 1 (sonnet/medium), builder 1 (session) · depth standard');
});

test("a builder started with the build_model's --model is counted on that model, not the session's", () => {
  const repo = tempDir('cost-line-');
  make(repo, 'builder', '20261218-shop', '10:00:00', 'sonnet/high');
  make(repo, 'builder', '20261218-shop', '10:30:00', 'opus/medium');
  assert.equal(line(repo, ['--since', '2026-12-18T10:00:00Z']).stdout.trim(), 'Agents: 2 — builder 2 (sonnet/high, opus/medium)');
});

test('the line names each role through the persona pack, and the default pack is sekiro', () => {
  const repo = tempDir('cost-line-');
  sh(repo, 'git init -q');
  make(repo, 'finder', 'r1', '10:00:00', 'sonnet/high');
  make(repo, 'finder', 'r1', '10:00:01', 'sonnet/high');
  const args = ['--since', '2026-12-18T10:00:00Z', '--also', 'bar-raiser=opus'];
  assert.equal(line(repo, args, repo, 'sekiro').stdout.trim(), 'Agents: 3 — Ashina no Tengu · finder 2 (sonnet/high 2), Maboroshi Ochō · bar-raiser 1 (opus)');
  assert.equal(line(repo, args, repo, 'halo').stdout.trim(), 'Agents: 3 — 117649 Despondent Pyre · finder 2 (sonnet/high 2), 05-032 Mendicant Bias · bar-raiser 1 (opus)');
  assert.equal(line(repo, args, repo, '').stdout.trim(), 'Agents: 3 — Ashina no Tengu · finder 2 (sonnet/high 2), Maboroshi Ochō · bar-raiser 1 (opus)');
  assert.equal(line(repo, args).stdout.trim(), 'Agents: 3 — finder 2 (sonnet/high 2), bar-raiser 1 (opus)');
});

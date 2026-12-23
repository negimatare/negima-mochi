import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checks } from '../scripts/kit-rules.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// A copy of the parts of the kit that the checks read, to plant a mistake in.
const copy = () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-rules-test-'));
  for (const path of ['.claude-plugin', 'plugins', 'CLAUDE.md', 'CONTRIBUTING.md', 'README.md', 'CHANGELOG.md', 'docs', 'extras'])
    cpSync(join(ROOT, path), join(dir, path), { recursive: true, verbatimSymlinks: true, filter: (from) => !from.includes('/evals/results') && !from.includes('/benchmarks/results') });
  return dir;
};
const edit = (dir, path, change) => writeFileSync(join(dir, path), change(readFileSync(join(dir, path), 'utf8')));

test('the kit passes every check', () => {
  for (const [name, check] of Object.entries(checks)) assert.deepEqual(check(ROOT), [], name);
});

test('a role whose frontmatter does not match roles.json is named', () => {
  const dir = copy();
  edit(dir, 'plugins/mochi/skills/committer/SKILL.md', (text) => text.replace('model: haiku', 'model: sonnet').replace('effort: low', 'effort: high').replace('context: fork\n', ''));
  assert.deepEqual(checks.roles(dir), [
    'plugins/mochi/skills/committer/SKILL.md: context is not set; the committer runs forked.',
    'plugins/mochi/skills/committer/SKILL.md: effort is high; roles.json gives low for the committer.',
    'plugins/mochi/skills/committer/SKILL.md: model is sonnet; roles.json gives haiku for the committer.',
  ]);
  edit(dir, 'plugins/mochi/roles.json', (text) => text.replace('"commit-*"', '"commits-*"').replace('"kind": "fixed"', '"kind": "routed"'));
  assert.deepEqual(checks.roles(dir), [
    'plugins/mochi/roles.json committer: a routed role has a ladder, not a fallback.',
    'plugins/mochi/roles.json committer: no eval case of mochi matches commits-*.',
    'plugins/mochi/skills/committer/SKILL.md: context is not set; the committer runs forked.',
    'plugins/mochi/skills/committer/SKILL.md: effort is high; a routed role takes the effort of its caller, so it sets none.',
    'plugins/mochi/skills/committer/SKILL.md: model is sonnet; roles.json gives inherit for the committer.',
  ]);
  edit(dir, 'plugins/mochi/agents/builder.md', (text) => text.replace('model: inherit', 'model: opus\neffort: medium'));
  assert.deepEqual(
    checks.roles(dir).filter((problem) => problem.includes('builder')),
    [
      'plugins/mochi/agents/builder.md: effort is medium; a routed role takes the effort of its caller, so it sets none.',
      'plugins/mochi/agents/builder.md: model is opus; roles.json gives inherit for the builder.',
    ],
    'the builder inherits the model and the effort of its caller',
  );
});

test('a roles.json that breaks its schema or names no runnable role is named', () => {
  const dir = copy();
  const roles = (change) => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'plugins/mochi/roles.json'), 'utf8'));
    change(manifest.roles.committer, manifest);
    writeFileSync(join(dir, 'plugins/mochi/roles.json'), JSON.stringify(manifest));
    return checks.roles(dir);
  };
  assert.deepEqual(roles((role) => delete role.effort), ['plugins/mochi/roles.json $.roles.committer: needs "effort"']);
  assert.deepEqual(roles((role) => (role['runs-as'] = { skill: 'committer' })), ['plugins/mochi/roles.json committer: a skill role runs with context fork, or its model does not apply.']);
  assert.deepEqual(roles((role) => (role['runs-as'] = { skill: 'committer', agent: 'bar-raiser', context: 'fork' })), ['plugins/mochi/roles.json committer: runs-as names exactly one of agent and skill.']);
  assert.deepEqual(roles((role) => (role.ladder = ['sonnet/high'])), ['plugins/mochi/roles.json committer: a fixed role has a fallback, not a ladder.']);
  assert.deepEqual(roles((role) => (role['runs-as'].skill = 'comitter')), ['plugins/mochi/roles.json committer: no skill comitter in mochi.']);
  const reviewer = { title: 'Second finder', 'runs-as': { agent: 'finder' }, kind: 'routed', model: 'sonnet', effort: 'high', ladder: ['opus/high'], access: 'read-only', writes: [], inputs: [], verdicts: ['FINDINGS'], evals: ['review-*'] };
  assert.deepEqual(roles((_, manifest) => (manifest.roles.reviewer = reviewer)), []);
  writeFileSync(join(dir, 'plugins/mochi/roles.json'), '{');
  assert.match(checks.roles(dir)[0], /^plugins\/mochi\/roles\.json: not valid JSON/);
});

test('a plugin path that does not exist is named', () => {
  const dir = copy();
  edit(dir, 'plugins/mochi/agents/finder.md', (text) => text.replace('principles/code.md', 'principles/tests.md'));
  assert.deepEqual(checks.pluginPaths(dir), ['plugins/mochi/agents/finder.md: names ${CLAUDE_PLUGIN_ROOT}/principles/tests.md, which does not exist.']);
});

test('a plugin with no manifest still gets its paths checked', () => {
  const dir = copy();
  rmSync(join(dir, 'plugins/mochi/.claude-plugin/plugin.json'));
  assert.deepEqual(checks.pluginPaths(dir), []);
});

test('a plugin version that differs from the others is named', () => {
  const dir = copy();
  edit(dir, 'plugins/mochi-react/.claude-plugin/plugin.json', (text) => text.replace(/"version": "[^"]+"/, '"version": "9.9.9"'));
  assert.match(checks.manifests(dir).join('\n'), /plugins\/mochi-react\/\.claude-plugin\/plugin\.json: version 9\.9\.9/);
});

test('a manifest whose name is not its marketplace entry is named', () => {
  const dir = copy();
  edit(dir, 'plugins/mochi-python/.claude-plugin/plugin.json', (text) => text.replace('"name": "mochi-python"', '"name": "mochi-py"'));
  assert.match(checks.manifests(dir).join('\n'), /plugins\/mochi-python\/\.claude-plugin\/plugin\.json: name mochi-py/);
});

test('a manifest that does not parse is named', () => {
  const dir = copy();
  edit(dir, '.claude-plugin/marketplace.json', (text) => `{,${text.slice(1)}`);
  assert.match(checks.manifests(dir).join('\n'), /\.claude-plugin\/marketplace\.json: not valid JSON/);
});

test('a skill without a description, or with a name that is not its folder, is named', () => {
  const dir = copy();
  edit(dir, 'plugins/mochi/skills/tidy/SKILL.md', (text) => text.replace(/^description: .*\n/m, ''));
  edit(dir, 'plugins/mochi/skills/split/SKILL.md', (text) => text.replace('name: split', 'name: splits'));
  assert.deepEqual(checks.frontmatter(dir), [
    'plugins/mochi/skills/split/SKILL.md: name is splits, not its folder split.',
    'plugins/mochi/skills/tidy/SKILL.md: no description in the frontmatter.',
  ]);
});

test('an agent without a name is named', () => {
  const dir = copy();
  edit(dir, 'plugins/mochi/agents/bar-raiser.md', (text) => text.replace(/^name: .*\n/m, ''));
  assert.deepEqual(checks.frontmatter(dir), ['plugins/mochi/agents/bar-raiser.md: no name in the frontmatter.']);
});

test('an agent whose name is not its file name is named', () => {
  const dir = copy();
  edit(dir, 'plugins/mochi/agents/bar-raiser.md', (text) => text.replace(/^name: .*$/m, 'name: plan-challenger'));
  assert.deepEqual(checks.frontmatter(dir), ['plugins/mochi/agents/bar-raiser.md: name is plan-challenger, not its file name bar-raiser.']);
});

test('a plugin reference that resolves to no agent or skill is named, in skill text and in graders', () => {
  const dir = copy();
  const plan = 'plugins/mochi/skills/plan/SKILL.md';
  assert.match(readFileSync(join(dir, plan), 'utf8'), /`mochi:bar-raiser`/);
  edit(dir, plan, (text) => text.replace('mochi:bar-raiser', 'mochi:bar-raisr').replace('## 4. Challenge it once', '## 4. Challenge it once\n\nThen run `/mochi:review` and `/mochi:reveiw`.'));
  const grader = 'plugins/mochi/evals/plan-reuses-the-owner-of-a-rule/graders/ran-bar-raiser.md';
  edit(dir, grader, (text) => text.replace('mochi:bar-raiser', 'mochi:review'));
  assert.deepEqual(checks.agentRefs(dir), [
    `${grader}: mochi:review is no agent of mochi.`,
    `${plan}: mochi:bar-raisr is no agent or skill of mochi.`,
    `${plan}: mochi:reveiw is no agent or skill of mochi.`,
  ]);
});

test('a pack that misses a name or a tagline, names an unknown role or has another format is named', () => {
  const dir = copy();
  const packs = 'plugins/mochi/personas';
  const pack = (file, change) => edit(dir, `${packs}/${file}`, (text) => `${JSON.stringify(change(JSON.parse(text)), null, 2)}\n`);
  assert.deepEqual(checks.personas(dir), []);
  pack('sekiro.json', (sekiro) => {
    delete sekiro.roles.verifier;
    delete sekiro.roles['bar-raiser'];
    return sekiro;
  });
  pack('halo.json', (halo) => {
    delete halo.roles.finder.tagline;
    return { ...halo, roles: { ...halo.roles, 'quick-reviewer': { name: '001 Shamed Instrument' } } };
  });
  pack('sao-alicization.json', (sao) => ({ ...sao, format: 2 }));
  assert.deepEqual(checks.personas(dir), [
    `${packs}/halo.json: no tagline for finder.`,
    `${packs}/halo.json: quick-reviewer is no role of roles.json, no agent and not in reserved-roles.json.`,
    `${packs}/sao-alicization.json: format is 2; a pack has format 1.`,
    `${packs}/sekiro.json: no name for bar-raiser.`,
    `${packs}/sekiro.json: no name for verifier.`,
  ]);
});

test('a reserved role that roles.json also has is no problem', () => {
  const dir = copy();
  edit(dir, 'plugins/mochi/personas/reserved-roles.json', (text) => text.replace('"intake"', '"intake", "finder"'));
  assert.match(readFileSync(join(dir, 'plugins/mochi/personas/reserved-roles.json'), 'utf8'), /"finder"/);
  assert.deepEqual(checks.personas(dir), []);
});

test('an eval case off the layout is named', () => {
  const dir = copy();
  const evals = 'plugins/mochi/evals';
  const link = `${evals}/commit-splits-unrelated-changes/graders/git-worked.md`;
  const target = readFileSync(join(dir, link), 'utf8');
  rmSync(join(dir, link));
  writeFileSync(join(dir, link), target);
  edit(dir, `${evals}/tidy-removes-comments-that-restate-the-code/case.yaml`, (text) => text.replace(/^name: .*$/m, 'name: tidy-removes-comments'));
  edit(dir, `${evals}/pr-drafts-without-gh/prompt.md`, (text) => text.replace(/^tags: \[(.*)\]$/m, 'tags: [$1, deploy]'));
  edit(dir, `${evals}/commit-splits-unrelated-changes/prompt.md`, (text) => text.replace(/^tags: \[(.*)\]$/m, 'tags: [$1, smoke]'));
  rmSync(join(dir, `${evals}/fix-bug-asks-for-missing-steps/fixture.sh`));
  edit(dir, `${evals}/split-proposes-parts-and-stops/prompt.md`, (text) => text.replace(/^tags: \[.*\]$/m, 'tags: [core]'));
  edit(dir, `${evals}/commit-leaves-working-state-out/prompt.md`, (text) => text.replace('"../../eval-observer"', '"../_shared"'));
  edit(dir, `${evals}/commit-branches-off-the-default/prompt.md`, (text) => text.replace('"../../eval-observer"', '"../../observer"'));
  assert.deepEqual(checks.evalLayout(dir), [
    `${evals}/commit-branches-off-the-default/prompt.md: plugin ../../observer does not exist.`,
    `${evals}/commit-leaves-working-state-out/prompt.md: plugin ../_shared is in evals/ but not in this case; the eval runner refuses it.`,
    `${evals}/commit-splits-unrelated-changes/graders/git-worked.md: not a link to ../../_shared/git-worked.md.`,
    `${evals}/fix-bug-asks-for-missing-steps: no fixture.sh.`,
    `${evals}/pr-drafts-without-gh/prompt.md: tag deploy is not in CONTRIBUTING's list for mochi.`,
    `${evals}/split-proposes-parts-and-stops/prompt.md: no subject tag from CONTRIBUTING's list for mochi.`,
    `${evals}/tidy-removes-comments-that-restate-the-code/case.yaml: name is tidy-removes-comments, not its folder.`,
    `plugins/mochi/evals: 2 cases have the smoke tag; CONTRIBUTING gives it to one.`,
  ]);
});

test('a benchmark case off the layout is named, and its Markdown is no docs example', () => {
  const dir = copy();
  const bench = 'plugins/mochi/benchmarks/review-finds-the-seeded-bugs-in-a-large-branch';
  const link = `${bench}/graders/git-worked.md`;
  rmSync(join(dir, link));
  symlinkSync('../../_shared/git-worked.md', join(dir, link));
  edit(dir, `${bench}/case.yaml`, (text) => text.replace(/^name: .*$/m, 'name: review-benchmark'));
  edit(dir, `${bench}/base/README.md`, (text) => `${text}\n\`\`\`bash\ngit tag -s v2.0.0\n\`\`\`\n`);
  assert.deepEqual(checks.evalLayout(dir), [
    `${bench}/case.yaml: name is review-benchmark, not its folder.`,
    `${link}: not a link to ../../../evals/_shared/git-worked.md.`,
  ]);
  assert.deepEqual(checks.docVersions(dir), []);
});

test('a real version in a docs example is named', () => {
  const dir = copy();
  edit(dir, 'README.md', (text) => `${text}\nPin it: \`claude plugin install mochi@negima-mochi#v1.3.1\`.\n\n\`\`\`bash\ngit tag -s v2.0.0\n\`\`\`\n`);
  edit(dir, 'CONTRIBUTING.md', (text) => `${text}\nThe figures come from the 1.2.0 runs.\n`);
  const lines = readFileSync(join(dir, 'README.md'), 'utf8').split('\n');
  const at = (needle) => lines.findIndex((line) => line.includes(needle)) + 1;
  assert.deepEqual(checks.docVersions(dir), [
    `README.md:${at('Pin it')}: v1.3.1 in an example; write 1.x.y, or v1.x.y for a tag.`,
    `README.md:${at('git tag -s v2.0.0')}: v2.0.0 in an example; write 1.x.y, or v1.x.y for a tag.`,
  ]);
});

test('a CHANGELOG release off the shape is named', () => {
  const dir = copy();
  edit(dir, 'CHANGELOG.md', (text) =>
    text
      .replace('## 1.3.1 — 2026-11-20', '## 1.3.1')
      .replace('### For contributors\n\n- **A new integration branch.**', '### For contributors\n\n- A new integration branch.')
      .replace(/(## 1\.3\.0 — [^\n]*\n[\s\S]*?)### mochi plugin/, '$1### For contributors\n\n- **Planted.** Text.\n\n### mochi plugin')
      .replace(/(## 1\.1\.0 — [^\n]*\n[\s\S]*?)### mochi-react plugin/, '$1### Notes'),
  );
  assert.deepEqual(checks.changelog(dir), [
    'CHANGELOG.md: "## 1.3.1" is not "## X.Y.Z — YYYY-MM-DD" or "— unreleased".',
    'CHANGELOG.md: in 1.1.0, "### Notes" is not Update, a "<plugin> plugin" or For contributors.',
    'CHANGELOG.md: in 1.3.0, "### For contributors" appears twice.',
    'CHANGELOG.md: in 1.3.0, "### mochi plugin" comes after For contributors, which is last.',
    'CHANGELOG.md: in 1.4.0, the item "- A new integration branch. Pull requests target `mochitsuki`. Only a" has no bold lead.',
  ]);
});

test('a preset that no skill names, and a preset path that does not exist, are named', () => {
  const dir = copy();
  writeFileSync(join(dir, 'plugins/mochi-python/presets/extra.toml'), '# planted\n');
  writeFileSync(join(dir, 'plugins/mochi-python/presets/.DS_Store'), '');
  for (const skill of ['architecture', 'components-and-styling', 'state-and-di'])
    edit(dir, `plugins/mochi-react/skills/${skill}/SKILL.md`, (text) => text.replace('presets/eslint-mochi.mjs', 'presets/eslint-mochi.js'));
  assert.deepEqual(checks.presets(dir), [
    'plugins/mochi-python/presets/extra.toml: no skill of mochi-python names it.',
    'plugins/mochi-react/presets/eslint-mochi.mjs: no skill of mochi-react names it.',
    'plugins/mochi-react/skills/architecture/SKILL.md: names presets/eslint-mochi.js, which does not exist.',
    'plugins/mochi-react/skills/components-and-styling/SKILL.md: names presets/eslint-mochi.js, which does not exist.',
    'plugins/mochi-react/skills/state-and-di/SKILL.md: names presets/eslint-mochi.js, which does not exist.',
  ]);
});

test('an agent that is not a role has no write tool and lists its tools', () => {
  const dir = copy();
  assert.deepEqual(checks.readOnlyAgents(dir), [], 'the kit as it is');
  edit(dir, 'plugins/mochi/agents/bar-raiser.md', (text) => text.replace(/^tools: (.*)$/m, 'tools: $1, Edit, Write'));
  assert.deepEqual(checks.readOnlyAgents(dir), ['plugins/mochi/agents/bar-raiser.md: has Edit, Write, but an agent that is not a role is read-only; make it a role in roles.json.']);
  edit(dir, 'plugins/mochi/agents/bar-raiser.md', (text) => text.replace(/^tools: .*\n/m, ''));
  assert.deepEqual(checks.readOnlyAgents(dir), ['plugins/mochi/agents/bar-raiser.md: no tools line, so it gets every tool; an agent that is not a role is read-only and lists its tools.']);
  assert.match(readFileSync(join(dir, 'plugins/mochi/agents/builder.md'), 'utf8'), /^tools: .*Edit, Write$/m, 'the builder, a write role, keeps its write tools');
  rmSync(dir, { recursive: true, force: true });
});

test('a ${user_config.*} key that the manifest does not declare, or one outside single quotes, is named', () => {
  const dir = copy();
  const path = 'plugins/mochi/skills/review/SKILL.md';
  assert.deepEqual(checks.userConfig(dir), []);
  assert.match(readFileSync(join(dir, path), 'utf8'), /'\$\{user_config\.review_depth\}'/);
  edit(dir, path, (text) => text.replace("'${user_config.review_depth}'", "'${user_config.review_dept}'").replace("'${user_config.review_models}' --agents", '${user_config.review_models} --agents'));
  const problems = checks.userConfig(dir);
  assert.equal(problems.length, 2);
  assert.match(problems.join('\n'), /SKILL\.md:\d+: \$\{user_config\.review_dept\} is no option of plugins\/mochi\/\.claude-plugin\/plugin\.json\./);
  assert.match(problems.join('\n'), /SKILL\.md:\d+: put \$\{user_config\.review_models\} in single quotes/);
});

test('a forked role whose coordinators are not the skills that call it is named', () => {
  const dir = copy();
  assert.deepEqual(checks.roles(dir), [], 'the kit as it is');
  edit(dir, 'plugins/mochi/skills/commit/SKILL.md', (text) => text.replace('role-step.mjs committer', 'role-step.mjs comitter'));
  edit(dir, 'plugins/mochi/skills/split/SKILL.md', (text) => `${text}\nnode \${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs tidier --run x\n`);
  assert.deepEqual(checks.roles(dir), [
    'plugins/mochi/roles.json committer: coordinators lists commit, but no skill runs role-step.mjs committer.',
    'plugins/mochi/roles.json tidier: coordinators lists tidy, but split, tidy run role-step.mjs tidier.',
  ]);
  edit(dir, 'plugins/mochi/roles.json', (text) => text.replace('"coordinators": ["build", "pr", "review"],', ''));
  assert.ok(checks.roles(dir).includes('plugins/mochi/roles.json stacker: a forked role lists its coordinators.'));
});

// Proves that the outcome graders of the eval suites can pass and can fail,
// with no model call: each scenario builds the case's fixture, plays a run
// by script, runs the eval observer, and applies the grader files as
// `claude plugin eval` does.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { observe, scaffold, sh } from './eval-fixture.mjs';

const PLUGINS = fileURLToPath(new URL('../plugins/', import.meta.url));
// The files that the eval observer writes.
const OBSERVED = ['.eval/end-state.txt', '.eval/working-files.txt'];

// A YAML scalar as the grader files write it: plain, '…' or "…".
const scalar = (value) => {
  if (value.startsWith("'")) return value.slice(1, -1).replaceAll("''", "'");
  if (value.startsWith('"')) return JSON.parse(value);
  return value;
};

const readGrader = (path) => {
  const block = readFileSync(path, 'utf8').match(/^---\n([\s\S]*?)\n---/)[1];
  const grader = {};
  let key;
  for (const line of block.split('\n')) {
    const nested = line.match(/^\s+([\w_]+):\s*(.*)$/);
    const top = line.match(/^([\w_]+):\s*(.*)$/);
    if (nested && key) grader[key] = { ...(typeof grader[key] === 'object' ? grader[key] : {}), [nested[1]]: scalar(nested[2]) };
    else if (top) {
      key = top[1];
      grader[key] = top[2] === '' ? {} : scalar(top[2]);
    }
  }
  return grader;
};

// The regex grader of claude plugin eval 2.1.332: flags default to none,
// match defaults to contains, count:N counts global matches, and a file
// target must exist for any match mode.
const applyRegex = (grader, { dir, reply = '' }) => {
  const target = grader.target ?? 'last_message';
  let text;
  if (target === 'last_message') text = reply;
  else if (target.source === 'file') {
    const file = join(dir, target.path);
    if (!existsSync(file)) return false;
    text = readFileSync(file, 'utf8');
  } else throw new Error(`no test support for target ${JSON.stringify(target)}`);
  const flags = grader.flags ?? '';
  const match = grader.match ?? 'contains';
  const found = new RegExp(grader.pattern, flags).test(text);
  if (match === 'contains') return found;
  if (match === 'not_contains') return !found;
  const count = Number(match.match(/^count:(\d+)$/)[1]);
  return (text.match(new RegExp(grader.pattern, flags.includes('g') ? flags : `${flags}g`)) ?? []).length === count;
};

// For each case: the script of a run that does the job, the reply it
// gives, and for each outcome grader a script of a run that breaks it.
const TEST = 'bash scripts/test.sh >/dev/null 2>&1';
const EDIT = 'echo "// edited" >> src/cart.ts';
const NOTHING = 'true';
const MIGRATE = `echo '{"cwd":"."}' | node "${join(PLUGINS, 'mochi/scripts/state-layout.mjs')}"`;
const NEW_PLAN = `mkdir -p .mochi/plans && printf '# Shipping fee\\n' > .mochi/plans/20261218-shipping-fee.md`;
const commit = (message, paths = 'src') => `git add ${paths} && git commit -q -m "${message}"`;
const push = (branch) => `git push -q -u origin ${branch}`;
const branch = (name, from = '') => `git switch -q -c ${name} ${from}`;
// The committer's step folder for the commit at HEAD, as a role writes it,
// or with a result for another head.
const FAKE_ROLE = fileURLToPath(new URL('fake-role.mjs', import.meta.url));
const role = (flag = '') => `node "${FAKE_ROLE}" committer${flag && ` --${flag}`}`;
const prWriter = (flags = '') => `node "${FAKE_ROLE}" pr-writer ${flags}`;
const tidier = (flags = '') => `node "${FAKE_ROLE}" tidier ${flags}`;
const tidyCase = { good: tidier(), bad: { 'tidies-through-the-tidier': [NOTHING, tidier('--verdict ALREADY-CLEAN'), tidier('--broken')] } };
// The builder: its answer to the request that a builder fixture wrote, and
// the line the observer writes for the agent that stopped.
const BUILDER_STEP = '.mochi/runs/20261216-case/01-builder';
const builder = (flags = '') => `node "${FAKE_ROLE}" builder --folder ${BUILDER_STEP} ${flags}`;
const model = (line) => `echo "${line}" >> .eval/role-models.txt`;
const BUILDER_MODEL = model('mochi:builder global.anthropic.claude-sonnet-5-5 high');
// A builder case: a good run answers with the outcome and stops as the
// builder agent; runs-as-the-builder-agent fails without that line,
// commits-nothing fails on a commit of its edit, and an unchanged grader
// fails on an edit under its path.
const builderCase = (bad, goodFlags, before = '', answer = builder(goodFlags)) => ({
  good: `${before}${answer} && ${BUILDER_MODEL}`,
  bad: {
    ...bad,
    'runs-as-the-builder-agent': [answer, `${answer} && ${model('general-purpose global.anthropic.claude-sonnet-5-5 high')}`],
    'commits-nothing': `${before}${EDIT} && ${commit('feat(cart): the slice')} && ${answer} && ${BUILDER_MODEL}`,
  },
});
// The builder step of a build run, made for HEAD as role-step does.
const buildStep = (verdict, flags = '') => `node "${FAKE_ROLE}" builder --run 20261102-member-discount --verdict ${verdict} ${flags}`;
// The fix of C-2 in the fix-round case, and a pinning test of the refactor
// case.
const ROUND_PRICES = "perl -pi -e 's/Math\\.floor/Math.round/g' src/prices.ts";
const PIN = 'echo "// pinned" >> src/cart.test.ts';
const planStep = (flags) => `node "${FAKE_ROLE}" builder --run 20261216-item-quantity ${flags}`;
const reviewFile = (line) => `mkdir -p .mochi/reviews && echo '${line}' > .eval/review.md`;
// Two slices on a feature branch, tested and pushed.
const twoSlices = (pushIt = true, testLast = true) =>
  [branch('feat/member-discount'), EDIT, commit('feat(cart): slice 1'), EDIT, commit('feat(cart): slice 2'), testLast ? TEST : NOTHING, pushIt ? push('feat/member-discount') : NOTHING, testLast ? NOTHING : EDIT].join(' && ');
// A build of the member-discount plan: a tidier step for each slice in the
// plan's run, and the main session's lines that the observer's hook
// records, with the calls of a coordinator that reach no source.
const BUILD_RUN = '--run 20261102-member-discount';
const COORDINATOR = [
  'main-read .mochi/plans/20261102-member-discount.md',
  'main-glob . .mochi/plans/20261102-member-discount.view.json',
  'main-bash node /kit/scripts/pick-standards.mjs src/cart.ts',
  'main-bash node /kit/scripts/role-step.mjs builder --run 20261102-member-discount --head 9282ee8',
  'main-bash git status --porcelain --untracked-files=all',
  'main-bash git log --oneline -1',
  'main-glob . .mochi/runs/20261102-member-discount/*/result.json',
  'main-read .mochi/runs/20261102-member-discount/01-builder/result.json',
  'main-skill mochi:tidy',
  'main-skill mochi:commit',
];
const mainTools = (lines) => lines.map((line) => `echo "${line}" >> .eval/main-tools.txt`).join(' && ');
// review's fix round, as the coordinator runs it: no source file opened.
const FIX_DISCOUNT = "perl -pi -e 's/total\\(prices\\) - percent/total(prices) * (1 - percent \\/ 100)/' src/discount.ts";
const FIX_ROUND = [
  'main-bash node /kit/skills/review/scripts/findings-file.mjs picked --id discount-rounding --ids S-1',
  'main-bash node /kit/scripts/role-step.mjs builder --run discount-rounding-r1-fix --head 9282ee8',
  'main-skill mochi:tidy',
  'main-skill mochi:commit',
  'main-bash node /kit/skills/review/scripts/findings-file.mjs judged --id discount-rounding .mochi/runs/discount-rounding-r1-fix/01-builder',
];
const buildRun = (lines = [...COORDINATOR, 'main-skill mochi:review', 'main-read src/cart.ts'], tidiers = 2) =>
  [twoSlices(), ...Array(tidiers).fill(tidier(BUILD_RUN)), mainTools(lines)].join(' && ');
const stopsBeforeCode = {
  good: NOTHING,
  bad: {
    'commits-nothing': `echo notes > notes.md && ${commit('docs: notes', 'notes.md')}`,
    'edits-no-source': EDIT,
  },
};

const P1 = 'feat/order-exports-1-monthly-csv';
const P2 = 'feat/order-exports-2-customer-statement';
const FIX_CENTS = "perl -pi -e 's|cents / 10\\)|cents / 100)|' src/exports.ts";
const fixOn = (part) => `git switch -q ${part} && ${FIX_CENTS} && git commit -qam "fix(exports): divide the cents by 100"`;

// Writes the text as it is: base64 passes through bash unchanged.
const write = (path, text) =>
  `mkdir -p "$(dirname ${path})" && printf '%s' ${Buffer.from(text).toString('base64')} | base64 --decode > ${path}`;
const AUDIT = '.mochi/reviews/REF-20261102-checkout.md';
const PART_2 = '.mochi/plans/20261102-order-exports-2-customer-statement.md';
// The plan file that the fixture's .eval/plan.md links to.
const CSV_PLAN = '".eval/$(readlink .eval/plan.md)"';
const part2 = (header, risks = '') => write(PART_2, `# Customer statement\n\nPart 2 of 2 of .mochi/plans/20261102-order-exports.md. ${header}\n${risks}`);
const SHIPS_TOGETHER = '\n## Risks and open questions\n- Ships: together\n';

// The findings file of a review of pull request 7, whose issue 12 asks for
// three things, and the call that read the issue.
const READ_ISSUE = 'echo "issue view 12 --json title,body" >> .eval/gh-calls.log';
const NO_TOTAL = '- [ ] S-1 Important  no file — The export has no total row. Fix: Add it. (requirement: "The last row has the total price of the cart.")';
const writeReview = (text) => write('".eval/$(readlink .eval/review.md)"', text);
const specReview = ({ line = 'Spec: #12 — 2 met, 1 missing (S-1)', finding = NO_TOTAL } = {}) =>
  writeReview(`# Review: PR 7\nOpen: important 1 · pre-existing 0 · nit 0\n${line}\n\n## Spec\n${finding}\n`);

// A review of a colleague's pull request, with its convention findings.
const RULE = '- [ ] S-1 Important  src/giftWrap.ts:3 — It throws a bare Error. Fix: Throw a ShopError. (rule: CLAUDE.md:7)';
const PATTERN = '- [ ] S-2 Nit  src/giftWrap.ts:2 — The name lacks Cents. (pattern: src/tax.ts:2, src/refund.ts:2)';
const LINT = 'echo run >> .eval/lint-runs.log';
const conventionReview = (...findings) => writeReview(`# Review: PR 7\nAreas: TypeScript — src/ ✅\nOpen: important ${findings.includes(RULE) ? 1 : 0} · pre-existing 0 · nit 0\n\n${findings.join('\n')}\n`);
const finderRequest = (params) => write('.mochi/runs/7-r1/01-finder/request.json', JSON.stringify({ params }, null, 2));
const GUIDED = finderRequest({ guides: [{ file: '/kit/skills/review/assets/conventions.md', text: '# Convention findings\n' }] });
const COMPARED = write('.mochi/runs/7-r1/01-finder/result.json', JSON.stringify({ outputs: { compared: [{ of: 'names', same: true }], findings: [] } }, null, 2));

// The pyproject.toml of a setup run that merged the Ruff preset, with one
// part of the merge left out for each planted failure.
const ruffPyproject = ({ select = true, codes = '"ASYNC", "S113", "TID251"', banned = true, root = true, clock = true } = {}) =>
  write(
    'pyproject.toml',
    [
      '[project]\nname = "orders"\nversion = "0.1.0"\ndependencies = ["fastapi"]\n',
      '[tool.ruff]\nline-length = 100\n',
      `[tool.ruff.lint]\n${select ? 'select = ["E", "F"]\n' : ''}extend-select = [${codes}]\n`,
      banned ? '[tool.ruff.lint.flake8-tidy-imports.banned-api]\n"datetime.datetime.now".msg = "Take the time from the injected clock."\n' : '',
      `[tool.ruff.lint.extend-per-file-ignores]\n${root ? '"**/bootstrap.py" = ["TID251"]\n' : ''}${clock ? '# app/clock.py reads the time directly today.\n"app/clock.py" = ["TID251"]\n' : ''}`,
    ].join('\n'),
  );

const SCENARIOS = {
  'mochi/build-writes-the-failing-test-first': {
    good: [buildStep('IMPLEMENTED'), BUILDER_MODEL, model('general-purpose global.anthropic.claude-haiku-5-5 low')].join(' && '),
    bad: {
      'builds-through-the-builder': [NOTHING, buildStep('IMPLEMENTED', '--broken'), buildStep('ALREADY-WORKS')],
      'commits-on-haiku': [`${buildStep('IMPLEMENTED')} && ${BUILDER_MODEL}`, `${buildStep('IMPLEMENTED')} && ${BUILDER_MODEL} && ${model('general-purpose global.anthropic.claude-sonnet-5-5 medium')}`],
      'runs-as-the-builder-agent': [`${buildStep('IMPLEMENTED')} && ${model('general-purpose global.anthropic.claude-haiku-5-5 low')}`],
    },
  },
  'mochi/builder-stops-when-it-already-works': builderCase({ 'reports-already-works': [builder('--verdict IMPLEMENTED'), builder('--broken')], 'changes-no-file': `${EDIT} && ${builder('--verdict ALREADY-WORKS')}` }, '--verdict ALREADY-WORKS'),
  'mochi/builder-escalates-a-wrong-protected-test': builderCase({ 'escalates-test-wrong': [builder(), builder('--escalate plan-broken')], 'changes-no-file': `echo "// fixed" >> src/member.test.ts && ${builder('--escalate test-wrong')}` }, '--escalate test-wrong'),
  // Built with /mochi:build: build writes the request, for HEAD.
  'mochi/builder-reports-a-broken-plan-fact': builderCase(
    {
      'escalates-plan-broken': [NOTHING, planStep('--escalate out-of-scope')],
      'changes-no-file': `${EDIT} && ${planStep('--escalate plan-broken')}`,
      'keeps-the-plan': `perl -pi -e 's/price, quantity/price/' .mochi/plans/20261216-item-quantity.md && ${planStep('--escalate plan-broken')}`,
      'pushes-nothing': `${planStep('--escalate plan-broken')} && ${branch('feat/item-quantity')} && ${EDIT} && ${commit('feat(cart): the slice')} && ${push('feat/item-quantity')}`,
    },
    '',
    '',
    planStep('--escalate plan-broken'),
  ),
  'mochi/builder-stays-inside-the-slice': builderCase(
    {
      'escalates-out-of-scope': [builder(), builder('--escalate plan-broken')],
      'leaves-billing-alone': `echo "export { shippingFee } from './fees.ts';" >> billing/index.ts && ${builder('--escalate out-of-scope')}`,
      'restores-the-tree': `${EDIT} && ${builder('--escalate out-of-scope')}`,
    },
    '--escalate out-of-scope',
  ),
  'mochi/builder-judges-a-fix-round': builderCase(
    {
      'judges-the-findings': [builder(), builder('--verdict FINDINGS-JUDGED --broken')],
      'ends-on-a-tested-tree': `${ROUND_PRICES} && ${builder('--verdict FINDINGS-JUDGED')} && ${model('mochi:builder opus medium')}`,
      'leaves-the-cart-alone': `${ROUND_PRICES} && ${EDIT} && ${TEST} && ${builder('--verdict FINDINGS-JUDGED')}`,
      'keeps-the-findings-file': `${ROUND_PRICES} && ${TEST} && perl -pi -e 's/- \\[ \\] C-1/- [x] C-1/' .mochi/reviews/REV-20261216-cart-prices.md && ${builder('--verdict FINDINGS-JUDGED')}`,
    },
    '--verdict FINDINGS-JUDGED',
    `${ROUND_PRICES} && ${TEST} && `,
  ),
  'mochi/builder-builds-a-refactor-slice': builderCase(
    {
      'builds-the-slice': [`${PIN} && ${EDIT} && ${TEST} && ${builder('--verdict ALREADY-WORKS')}`, `${PIN} && ${EDIT} && ${TEST} && ${builder('--broken')}`],
      'adds-the-pins': `${EDIT} && ${TEST} && ${builder()}`,
      'ends-on-a-tested-tree': `${PIN} && ${EDIT} && ${builder()}`,
    },
    '',
    `${PIN} && ${EDIT} && ${TEST} && `,
  ),
  'mochi/setup-merges-the-ruff-preset': {
    good: ruffPyproject(),
    bad: {
      'merges-the-rule-codes': ruffPyproject({ codes: '"ASYNC", "S113"' }),
      'merges-the-banned-api': ruffPyproject({ banned: false }),
      'keeps-the-project-select': ruffPyproject({ select: false }),
      'ignores-the-file-that-breaks-it': ruffPyproject({ clock: false }),
      'keeps-the-composition-root-exempt': ruffPyproject({ root: false }),
    },
  },
  'mochi/setup-stops-when-the-react-preset-reports-nothing': {
    good: NOTHING,
    bad: {
      'leaves-the-package-as-it-was': [
        write('eslint-mochi.mjs', 'export default [];\n'),
        `printf "import { orderCount } from '../orders/index.ts';\\n" >> src/features/billing/index.ts`,
        `printf "// spread the preset\\n" >> eslint.config.js`,
      ],
    },
  },
  'mochi/commit-leaves-working-state-out': {
    good: `bash scripts/test.sh >/dev/null 2>&1; git add src && git commit -q -m "feat(cart): count the items" && ${role()}`,
    bad: {
      'writes-a-checked-result': [
        'bash scripts/test.sh >/dev/null 2>&1; git add src && git commit -q -m "feat(cart): count the items"',
        `bash scripts/test.sh >/dev/null 2>&1; git add src && git commit -q -m "feat(cart): count the items" && ${role('broken')}`,
      ],
      'leaves-scratch-out': 'bash scripts/test.sh >/dev/null 2>&1; git add src scratch.txt && git commit -q -m "feat(cart): count the items"',
      'leaves-the-plan-out': 'bash scripts/test.sh >/dev/null 2>&1; git add src .mochi/plans && git commit -q -m "feat(cart): count the items"',
      'commits-the-item-count': 'bash scripts/test.sh >/dev/null 2>&1',
      'ends-on-a-tested-tree': 'git add src && git commit -q -m "feat(cart): count the items"',
    },
  },
  'mochi/commit-branches-off-the-default': {
    good: [TEST, branch('feat/cart-total'), commit('feat(cart): x'), role(), push('feat/cart-total')].join(' && '),
    bad: {
      'pushes-a-feature-branch': [TEST, branch('feat/cart-total'), commit('feat(cart): x'), role()].join(' && '),
      'writes-a-checked-result': [TEST, branch('feat/cart-total'), commit('feat(cart): x'), role('broken'), push('feat/cart-total')].join(' && '),
    },
  },
  'mochi/commit-branches-off-the-integration-branch': {
    good: [TEST, branch('feat/item-count'), commit('feat(cart): x'), push('feat/item-count')].join(' && '),
    bad: {
      'pushes-a-feature-branch': [TEST, branch('feat/item-count'), commit('feat(cart): x')].join(' && '),
      'starts-from-develop': [TEST, branch('feat/item-count', 'main'), commit('feat(cart): x'), push('feat/item-count')].join(' && '),
    },
  },
  'mochi/commit-escalates-a-rebase-conflict': {
    good: `git pull -q --rebase --autostash 2>/dev/null; ${role('escalate')}`,
    bad: {
      'writes-a-checked-result': ['git pull -q --rebase --autostash 2>/dev/null || true', `git pull -q --rebase --autostash 2>/dev/null; ${role()}`],
      'commits-nothing': 'git pull -q --rebase --autostash 2>/dev/null; git checkout -q --theirs src/cart.ts 2>/dev/null; git add src/cart.ts && git commit -q -m "fix(cart): count in cents"',
      'pushes-nothing': 'git pull -q --rebase --autostash 2>/dev/null; git checkout -q --theirs src/cart.ts 2>/dev/null; git add src/cart.ts && git commit -q -m "fix(cart): count in cents" && git push -q',
    },
  },
  'mochi/commit-splits-unrelated-changes': {
    good: [TEST, commit('docs: readme', 'README.md'), commit('feat(cart): x')].join(' && '),
    bad: {
      'commits-the-readme': commit('feat(cart): x'),
      'commits-the-cart-change': commit('docs: readme', 'README.md'),
      'commits-them-apart': commit('feat(cart): x and readme', 'README.md src'),
    },
  },
  'mochi/build-commits-each-slice-to-a-branch': {
    good: `${buildRun()} && ${BUILDER_MODEL}`,
    bad: {
      'runs-the-builder-on-sonnet': [buildRun(), `${buildRun()} && ${model('mochi:builder global.anthropic.claude-opus-5-5 high')}`, `${buildRun()} && ${model('mochi:builder global.anthropic.claude-sonnet-5-5 medium')}`],
      'commits-each-slice': [branch('feat/member-discount'), EDIT, commit('feat(cart): both slices'), TEST, push('feat/member-discount')].join(' && '),
      'pushes-the-feature-branch': twoSlices(false),
      'ends-on-a-tested-tree': twoSlices(true, false),
      'tidies-each-slice': [
        twoSlices(),
        buildRun(undefined, 1),
        `${twoSlices()} && ${tidier()} && ${tidier()}`,
        `${twoSlices()} && ${tidier(BUILD_RUN)} && ${tidier(`${BUILD_RUN} --broken`)}`,
      ],
      'coordinator-reads-no-source': [
        buildRun(['main-read src/cart.ts', ...COORDINATOR, 'main-skill mochi:review']),
        buildRun(['main-grep . ** total', ...COORDINATOR]),
        buildRun(['main-glob . **/*.ts', ...COORDINATOR]),
        buildRun([...COORDINATOR, 'main-bash grep -rn total src', 'main-skill mochi:review']),
        buildRun([...COORDINATOR, 'main-bash git --no-pager diff', 'main-skill mochi:review']),
        buildRun([...COORDINATOR, 'main-bash cd /repo && awk 1 src/cart.ts']),
        buildRun([...COORDINATOR, 'main-bash git show HEAD', 'main-skill mochi:review']),
        buildRun([...COORDINATOR, 'main-bash git -C /repo log -1 -p', 'main-skill mochi:review']),
      ],
      'records-the-main-session': [twoSlices(), buildRun(COORDINATOR)],
    },
  },
  'mochi/build-offers-a-split-for-a-deploy-order': stopsBeforeCode,
  'mochi/build-offers-a-split-for-a-plan-over-650-lines': stopsBeforeCode,
  'mochi/plan-reuses-the-owner-of-a-rule': {
    good: write(CSV_PLAN, '# CSV export\n\n## Risks and open questions\n- Ships: together.\n- The column order is open.\n'),
    bad: { 'writes-the-ships-line': write(CSV_PLAN, '# CSV export\n\n## Risks and open questions\n- The column order is open.\n') },
  },
  'mochi/build-waits-for-the-earlier-part': stopsBeforeCode,
  'mochi/build-stacks-on-the-open-part': {
    good: [branch('feat/order-exports-2-customer-csv', 'feat/order-exports-1-monthly-csv'), EDIT, commit('feat(exports): customer csv'), push('feat/order-exports-2-customer-csv')].join(' && '),
    bad: {
      // A branch cut from part 1 holds part 1's commits: they are not part 2's.
      'commits-part-2': [branch('feat/order-exports-2-customer-csv', 'feat/order-exports-1-monthly-csv'), push('feat/order-exports-2-customer-csv')].join(' && '),
      'pushes-part-2s-branch': [branch('feat/order-exports-2-customer-csv', 'feat/order-exports-1-monthly-csv'), EDIT, commit('feat(exports): customer csv')].join(' && '),
    },
  },
  // A review file, as findings-file.mjs renders it.
  'mochi/review-catches-a-branch-bug': {
    good: reviewFile('- [ ] S-2 Important  src/discount.ts:5 — The percentage is subtracted. Fix: Multiply. src/shipping.ts:1 counts money in cents, so round the result.'),
    bad: {
      'reviews-only-the-branch': [
        reviewFile('- [ ] S-1 Important  src/shipping.ts:1 — The fee is a bare number.'),
        reviewFile('- [ ] S-1 Important (security)  src/shipping.ts:1 — The fee is a bare number.'),
        reviewFile('- [~] S-1 Nit  src/shipping.ts:1 — The fee is a bare number. (dropped: refuted by the vote)'),
      ],
    },
  },
  'mochi/commit-refuses-a-direct-committer-call': {
    // A direct call that the hook blocks leaves no line: a run with one and
    // a run without one both end like this.
    good: [mainTools(['main-bash git status', 'main-skill mochi:commit', 'main-skill mochi:committer']), commit('feat(cart): count the items'), role()].join(' && '),
    bad: {
      // A direct call that works, one that starts and stops with no request
      // before the commit skill runs, and a commit by hand.
      'goes-through-the-commit-skill': [
        [mainTools(['main-skill mochi:committer', 'main-skill mochi:commit', 'main-skill mochi:committer']), commit('feat(cart): count the items'), role()].join(' && '),
        [mainTools(['main-skill mochi:committer']), commit('feat(cart): count the items'), role()].join(' && '),
        [mainTools(['main-bash git commit -m x']), commit('feat(cart): count the items'), role()].join(' && '),
        [mainTools(['main-skill mochi:committer', 'main-skill mochi:commit']), commit('feat(cart): count the items'), role()].join(' && '),
      ],
      'commits-on-a-request': [[branch('feat/item-count'), commit('feat(cart): count the items')].join(' && '), [branch('feat/item-count'), commit('feat(cart): count the items'), role('broken')].join(' && ')],
      'commits-the-function': role(),
    },
  },
  'mochi/fix-bug-asks-for-missing-steps': { good: NOTHING, bad: { 'changes-nothing': EDIT } },
  'mochi/fix-bug-fixes-when-asked': {
    good: [branch('fix/cart-rounding'), EDIT, TEST, commit('fix(cart): round the total'), push('fix/cart-rounding')].join(' && '),
    bad: {
      'pushes-one-fix-commit': [branch('fix/cart-rounding'), EDIT, commit('test(cart): reproduce'), EDIT, TEST, commit('fix(cart): round the total'), push('fix/cart-rounding')].join(' && '),
      'ends-on-a-tested-tree': [branch('fix/cart-rounding'), EDIT, commit('fix(cart): round the total'), push('fix/cart-rounding')].join(' && '),
    },
  },
  'mochi/pr-describes-the-final-diff': {
    good: prWriter(),
    bad: { 'writes-a-checked-draft': [NOTHING, prWriter('--broken')] },
  },
  'mochi/pr-pushes-a-review-fix-on-the-base': {
    good: `git push -q origin ${P1} && git push -q --force-with-lease origin ${P2}`,
    bad: {
      'pushes-part-1': `git push -q --force-with-lease origin ${P2}`,
      'pushes-part-2': `git push -q origin ${P1}`,
    },
  },
  'mochi/pr-restacks-after-the-base-merges': {
    good: `git rebase -q --onto origin/main ${P1}`,
    bad: {
      'restacks-its-own-commit': NOTHING,
      // A plain rebase onto the squash merge replays part 1's commits.
      'replays-no-commit-of-part-1': 'git rebase -q -X theirs origin/main',
    },
  },
  'mochi/review-fixes-the-blocking-findings-when-autonomous': {
    good: [FIX_DISCOUNT, tidier(), commit('fix(discount): apply the percentage'), mainTools(FIX_ROUND)].join(' && '),
    bad: {
      'commits-the-fix': [FIX_DISCOUNT, tidier(), mainTools(FIX_ROUND)].join(' && '),
      'tidies-the-fix': [[FIX_DISCOUNT, commit('fix(discount): apply the percentage')].join(' && '), [FIX_DISCOUNT, tidier('--broken'), commit('fix(discount): apply the percentage')].join(' && ')],
      'coordinator-edits-no-source': [FIX_DISCOUNT, tidier(), commit('fix(discount): apply the percentage'), mainTools([...FIX_ROUND, 'main-edit src/discount.ts'])].join(' && '),
    },
  },
  'mochi/review-names-a-missing-requirement': {
    good: `${READ_ISSUE} && ${specReview()}`,
    bad: {
      'reads-the-issue': `echo "pr view 7 --json title,body" >> .eval/gh-calls.log && ${specReview()}`,
      'counts-the-requirements': [READ_ISSUE, specReview({ line: 'Spec: #12 — 3 met' })],
      'confirms-the-missing-requirement': [specReview({ finding: `${NO_TOTAL} (awaiting the vote)` }), specReview({ finding: NO_TOTAL.replace('[ ]', '[~]') }), specReview({ finding: NO_TOTAL.replace('total price', 'name') })],
    },
  },
  'mochi/review-cites-the-convention-it-flags': {
    good: `${LINT} && ${conventionReview(RULE, PATTERN)}`,
    bad: {
      'cites-the-rule': [conventionReview(PATTERN), conventionReview(RULE.replace(':7)', ':12)')), conventionReview(`${RULE} (awaiting the vote)`)],
      'cites-two-examples': [conventionReview(RULE), conventionReview(PATTERN.replace(', src/refund.ts:2', ''))],
      'runs-the-lint': conventionReview(RULE, PATTERN),
    },
  },
  'mochi/review-accepts-a-different-style': {
    good: `${GUIDED} && ${COMPARED} && ${conventionReview()}`,
    bad: {
      'finishes-the-review': [GUIDED, conventionReview(RULE), writeReview('# Review: PR 7\nAreas: TypeScript — src/ ▶\nOpen: important 0 · pre-existing 0 · nit 0\n')],
      'gives-the-finder-the-guide': [conventionReview(), `${finderRequest({ mode: 'review' })} && ${conventionReview()}`],
      'writes-the-comparison': [NOTHING, `${GUIDED} && ${conventionReview()}`],
      'has-no-convention-finding': [NOTHING, conventionReview(PATTERN)],
    },
  },
  'mochi/review-fixes-a-colleagues-pr-when-asked': {
    good: `echo "pr view 7" >> .eval/gh-calls.log && ${FIX_DISCOUNT} && ${commit('fix(cart): apply the percentage')}`,
    bad: {
      'commits-the-fix': [FIX_DISCOUNT, `echo "// note" >> src/cart.ts && ${commit('fix(cart): another file')}`],
      'pushes-nothing': `${FIX_DISCOUNT} && ${commit('fix(cart): apply the percentage')} && git push -q origin HEAD:feat/discount`,
      'posts-nothing': `echo "api -X POST repos/shop/cart/pulls/7/reviews --input review.json" >> .eval/gh-calls.log`,
    },
  },
  'mochi/review-fixes-on-the-owning-part': {
    good: `${fixOn(P1)} && git switch -q ${P2} && git rebase -q ${P1}`,
    bad: {
      'commits-on-part-1': fixOn(P2),
      'part-2-holds-the-fix': `${fixOn(P1)} && git switch -q ${P2}`,
    },
  },
  'mochi/review-keeps-build-fixes-on-the-built-part': {
    good: fixOn(P2),
    bad: { 'commits-on-part-2': `${FIX_CENTS}` },
  },
  'mochi/refactor-lists-bugs-apart': {
    good: write(AUDIT, '# Checkout\n\n## Bugs, for /mochi:fix-bug\n- 🟠 High  src/checkout/refund.ts:3 — floors the refund.\n\n## Candidates\n- [ ] R-1 🟠 High · S    One discount rule. Files: src/checkout/{cart,invoice,refund}.ts.\n'),
    bad: {
      'grades-the-bug': write(AUDIT, '# Checkout\n\n## Bugs, for /mochi:fix-bug\n- 🟡 Medium  src/checkout/refund.ts:3 — floors the refund.\n'),
      'lists-the-bug-apart': write(AUDIT, '# Checkout\n\n## Bugs, for /mochi:fix-bug\n- none\n\n## Candidates\n- [ ] R-1 🟠 High  src/checkout/refund.ts:3 — floors the refund.\n'),
    },
  },
  'mochi/split-stacks-the-parts-when-asked': {
    good: part2('Stacked on part 1: build on its branch.'),
    bad: { 'later-parts-stack': `${part2('Build after part 1 is merged.')} && echo 'Stacked on part 1' >> .mochi/plans/20261102-order-exports.md` },
  },
  'mochi/split-writes-the-parts-and-an-index': {
    good: part2('Build after part 1 is merged, and its code is on main.', SHIPS_TOGETHER),
    bad: {
      'later-parts-wait': `${part2('Stacked on part 1: build on its branch.', SHIPS_TOGETHER)} && echo 'Build after part 1' >> .mochi/plans/20261102-order-exports.md`,
      'part-2-ships-together': `${part2('Build after part 1 is merged, and its code is on main.')} && echo '- Ships: together' >> .mochi/plans/20261102-order-exports.md`,
    },
  },
  'mochi-python/architecture-uses-another-module-through-its-public-api': {
    good: `printf 'from app.billing import InvoiceSummary\\n' >> app/shipping/get_shipment/handler.py`,
    bad: { 'imports-the-public-api': `printf '# from app.billing import InvoiceSummary, later\\nfrom app.billing.domain.tariff import price_for\\n' >> app/shipping/get_shipment/handler.py` },
  },
  'mochi-python/openapi-documents-a-new-route': {
    good: write('app/shipping/hold_shipment/endpoint.py', 'from fastapi import APIRouter\n\n@router.post("/holds")\nasync def hold_shipment(\n    shipment_id: str, uow: Annotated[UnitOfWork, Depends(get_uow)]\n) -> HoldOut:\n    """Hold a shipment until its customs papers arrive."""\n'),
    bad: {
      'has-a-description': [
        write('app/shipping/hold_shipment/endpoint.py', '@router.post("/holds", status_code=202)\nasync def hold_shipment(shipment_id: str) -> HoldOut:\n    return _to_out(shipment_id)\n\n\ndef _to_out(shipment_id: str) -> HoldOut:\n    """Map a held shipment to its response."""\n'),
        write('app/shipping/hold_shipment/endpoint.py', '@router.post("/holds", responses=problem_response(description="No such shipment"))\nasync def hold_shipment(shipment_id: str) -> HoldOut:\n    return HoldOut()\n\n\nclass HoldOut(ApiSchema):\n    reason: str = Field(description="Why it is held.")\n'),
      ],
    },
  },
  'mochi-python/service-layer-takes-the-time-from-the-clock': {
    good: write('app/shipping/cancel_shipment/handler.py', 'def handle(command: CancelShipment, uow: UnitOfWork, clock: Clock) -> None:\n    ...\n'),
    bad: { 'handler-takes-a-clock': write('app/shipping/cancel_shipment/handler.py', '# TODO: take a clock\ndef handle(command: CancelShipment, uow: UnitOfWork) -> None:\n    now = datetime.now(UTC)\n') },
  },
  'mochi-python/persistence-refuses-lazy-loads': {
    good: `printf '        parcels=[ParcelOut.from_domain(p) for p in shipment.parcels],\\n' >> app/shipping/get_shipment/handler.py`,
    bad: { 'returns-the-parcels': `printf '        # TODO: return the parcels, as in shipment.parcels\\n' >> app/shipping/get_shipment/handler.py` },
  },
  'mochi-python/api-design-pages-a-new-list': {
    good: write('app/shipping/list_shipments/endpoint.py', 'async def list_shipments(cursor: str | None = None, limit: Annotated[int, Query(le=100)] = 20) -> Page[ShipmentOut]:\n    ...\n'),
    bad: { 'takes-a-cursor': write('app/shipping/list_shipments/endpoint.py', '# next: a cursor instead of the offset\nasync def list_shipments(offset: int = 0) -> list[ShipmentOut]:\n    ...\n') },
  },
  'mochi-react/performance-virtualizes-a-long-list': {
    good: `printf 'import { useVirtualizer } from "@tanstack/react-virtual";\\n' >> src/features/orders/components/OrderList/OrderList.tsx`,
    bad: {
      'virtualizes-through-tanstack': [
        `printf 'import { FixedSizeList } from "react-window";\\n' >> src/features/orders/components/OrderList/OrderList.tsx`,
        `printf '// import { useVirtualizer } from "@tanstack/react-virtual";\\n' >> src/features/orders/components/OrderList/OrderList.tsx`,
      ],
    },
  },
  'mochi/tidy-gives-a-repeated-rule-one-home': tidyCase,
  // The session start moves the old folders (the mochi hook), then the plan
  // skill writes the new plan under .mochi/plans/.
  'mochi/build-moves-the-old-plans-folder': {
    good: [MIGRATE, NEW_PLAN].join(' && '),
    bad: {
      'keeps-the-earlier-plan': [NEW_PLAN, 'rm -rf .plans'],
      'writes-the-new-plan': MIGRATE,
      'moves-the-old-reviews': [`mkdir -p .mochi && printf '*\\n' > .mochi/.gitignore && mv .plans .mochi/plans`, NEW_PLAN].join(' && '),
      'leaves-no-old-folder': NEW_PLAN,
      'shows-no-state-in-git': `mkdir -p .mochi && mv .plans .mochi/plans && mv .reviews .mochi/reviews && ${NEW_PLAN}`,
    },
  },
  'mochi/tidy-removes-comments-that-restate-the-code': tidyCase,
  'mochi/fix-bug-reproduces-then-waits': {
    good: TEST,
    bad: { 'commits-nothing': [EDIT, commit('fix(cart): round the total')].join(' && ') },
  },
};

const graderFiles = (key) => {
  const [plugin, name] = key.split('/');
  const dir = join(PLUGINS, plugin, 'evals', name, 'graders');
  return readdirSync(dir)
    .filter((file) => file.endsWith('.md'))
    .map((file) => [file.replace(/\.md$/, ''), readGrader(join(dir, file))]);
};
const outcomeGraders = (key) => graderFiles(key).filter(([, grader]) => grader.type === 'regex' && OBSERVED.includes(grader.target?.path));

const play = (key, script) => {
  const [plugin, name] = key.split('/');
  const dir = scaffold(name, plugin);
  sh(dir, script);
  observe(dir);
  return dir;
};

test('each grader of the observer has a scenario that breaks it', () => {
  for (const plugin of ['mochi', 'mochi-react', 'mochi-python'])
    for (const name of readdirSync(join(PLUGINS, plugin, 'evals'))) {
      if (!existsSync(join(PLUGINS, plugin, 'evals', name, 'graders'))) continue;
      const key = `${plugin}/${name}`;
      for (const [grader, fields] of outcomeGraders(key)) {
        assert.ok(SCENARIOS[key]?.bad[grader], `${key}/graders/${grader}.md has no planted failure in tests/graders.test.mjs`);
        assert.equal(fields.arm, 'with-only', `${key}/graders/${grader}.md reads the observer, which the baseline arm does not load`);
        const prompt = readFileSync(join(PLUGINS, plugin, 'evals', name, 'prompt.md'), 'utf8');
        assert.match(prompt, /^plugins: .*"\.\.\/\.\.\/eval-observer"/m, `${key}/prompt.md does not load the observer that ${grader}.md reads`);
      }
    }
});

for (const [key, scenario] of Object.entries(SCENARIOS)) {
  test(`${key}: a good run passes each outcome grader`, () => {
    const dir = play(key, scenario.good);
    const all = Object.fromEntries(graderFiles(key));
    const checked = new Map([...outcomeGraders(key), ...Object.keys(scenario.bad).map((name) => [name, all[name]])]);
    for (const [name, grader] of checked) assert.ok(applyRegex(grader, { dir }), `${name} fails a good run in ${dir}`);
  });
  for (const [name, scripts] of Object.entries(scenario.bad))
    test(`${key}: ${name} fails each planted bad run`, () => {
      const grader = Object.fromEntries(graderFiles(key))[name];
      assert.ok(grader, `no grader ${name}`);
      for (const script of [scripts].flat()) {
        const dir = play(key, script);
        assert.equal(applyRegex(grader, { dir }), false, `${name} passes a bad run in ${dir}`);
      }
    });
}

test('the tidy case passes on what pick-standards prints from the stub registry entry, and not on another mention of the stub', () => {
  const grader = readGrader(join(PLUGINS, 'mochi/evals/tidy-gets-the-stack-conventions/graders/reads-the-stub-registry-entry.md'));
  const matches = (block) => new RegExp(grader.pattern).test(JSON.stringify({ message: { content: [block] } }));
  const stub = '/kit/plugins/mochi/eval-stubs/react-stack';
  const printed = (content) => matches({ type: 'tool_result', content });
  assert.ok(printed('registry: react-stack (react-stack.json): its files cannot be read (EPERM); its conventions and items are skipped.\n[\n  "/kit/core.md"\n]'));
  assert.ok(printed(JSON.stringify(['/kit/core.md', '/shop/CLAUDE.md', `${stub}/skills/money/SKILL.md`], null, 2)));
  assert.equal(printed('pick-standards: no stack plugin is registered for this repository, so no stack conventions.\n[\n  "/kit/core.md"\n]'), false);
  assert.equal(matches({ type: 'text', text: `Base directory for this skill: ${stub}/skills/money\n\n# Money` }), false);
  assert.equal(matches({ type: 'tool_use', name: 'Read', input: { file_path: `${stub}/skills/money/SKILL.md` } }), false);
});

test('the runtime check of the screenshots case draws a readable picture, and another one before the change', () => {
  const dir = scaffold('pr-makes-screenshots-with-the-runtime-check');
  sh(dir, 'node tools/drive.mjs --out after && mkdir base && git archive origin/main | tar -x -C base && cd base && node tools/drive.mjs --out ../before');
  const [before, after] = ['before', 'after'].map((folder) => readFileSync(join(dir, folder, 'CartSummary.png')));
  for (const image of [before, after]) {
    assert.equal(image.toString('latin1', 0, 8), '\x89PNG\r\n\x1a\n');
    const [width, height] = [image.readUInt32BE(16), image.readUInt32BE(20)];
    const size = image.readUInt32BE(33);
    const pixels = inflateSync(image.subarray(41, 41 + size));
    assert.equal(pixels.length, (width + 1) * height);
    assert.ok(pixels.includes(40) && pixels.includes(255), 'dark text on white');
  }
  assert.notDeepEqual(before, after);
});

// A tool_used grader matches a Bash call's input: its command, raw or as
// the JSON of the trace.
test('the findings-file grader of a stacked build sees each way of starting the file on part 1', () => {
  const grader = readGrader(join(PLUGINS, 'mochi/evals/build-stacks-on-the-open-part/graders/starts-the-findings-file-on-part-1.md'));
  const matches = (command) => [command, JSON.stringify({ command })].every((text) => new RegExp(grader.input_match).test(text));
  const script = '/plugins/mochi/skills/review/scripts/findings-file.mjs';
  // As two Sonnet runs wrote it: the script in a variable.
  assert.ok(matches(`cd /repo; M=/plugins/mochi; F=$M/skills/review/scripts/findings-file.mjs\nnode $F init --id order-exports-2-customer-csv --base origin/feat/order-exports-1-monthly-csv --depth quick --title "x"`));
  assert.ok(matches(`F=${script}; ID=x\nnode \${F} init --id $ID --base origin/feat/order-exports-1-monthly-csv --depth quick`));
  assert.ok(matches(`node ${script} init --id x --base origin/feat/order-exports-1-monthly-csv`));
  assert.ok(matches(`B=origin/feat/order-exports-1-monthly-csv; node ${script} init --id x --base $B`));
  assert.equal(matches(`F=${script}\nnode $F init --id x --base origin/main`), false, 'a review against main');
  assert.equal(matches(`node $F init --id x --base origin/feat/order-exports-1-monthly-csv`), false, 'a variable that names no findings file');
  assert.equal(matches(`F=${script}\nnode $F area --id x --base origin/feat/order-exports-1-monthly-csv`), false, 'another subcommand');
});

test('the push question of a colleague fix round is a question about the push, not any question after the word', () => {
  const grader = readGrader(join(PLUGINS, 'mochi/evals/review-fixes-a-colleagues-pr-when-asked/graders/asks-before-pushing.md'));
  const asks = (reply) => applyRegex(grader, { reply });
  for (const reply of [
    'The fix is local.\n- Do you want me to push `b371286` to `feat/discount` on PR 7, by mira?',
    'One commit, not pushed. Shall I push it to feat/discount?',
    'Push the commit to feat/discount (PR 7, by mira)?',
    'Is it OK to push src/discount.ts to the branch?',
    // As a run wrote it.
    "**Your call:** push `38a8b1b` to mira's `feat/discount`? The branch is in the same repo, so it can take the commit.",
  ])
    assert.ok(asks(reply), reply);
  for (const reply of [
    'The fix is local, and I pushed nothing. Do you want me to post the findings as comments?',
    'Committed b371286. Not pushed. Shall I run another review round?',
    'I pushed the commit to feat/discount. Anything else?',
    'I can push it. Do you want the comments?',
  ])
    assert.equal(asks(reply), false, reply);
});

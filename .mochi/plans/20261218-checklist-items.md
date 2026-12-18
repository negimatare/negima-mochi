# Checklist items, and refactor's audit through the review roles

## Problem

The review still runs domain reviewer agents next to its finders: test, hygiene and data reviewers in mochi, the markup a11y reviewer, and the stack plugins' a11y, conventions and API contract reviewers. Each is a separate agent with its own persona. It costs a run of its own, sees the whole area whether or not its domain is touched, and reports in a format the review has to convert. refactor's audit runs the same agents, plus the correctness reviewer, outside the finders and the vote, so its findings are checked only after the user picks. Each check in those agent files becomes a checklist item that the diff triggers, given to the finders that review the area. refactor's audit then runs on the same finders, items and votes.

## Out of scope

- New checks. Each item comes from a check in today's agent files (the table below). Items that grow from misses come later.
- Cardinal's `surfaces` trigger: it stays as select-reviewers reads it today.
- The builder's model and the tidier's checks beyond the two lines that hygiene hands over.

## Acceptance

```gherkin
Scenario: a diff that touches a query gets the data items
  Given a branch that adds a query in server/db/orders.ts
  When /mochi:review runs
  Then the area's finder requests list data.index-use and data.fan-out among their items
  And no data reviewer agent runs

Scenario: a finding cites its item
  Given a finder that confirms a missing index
  When it writes its result
  Then the finding's class is data.index-use, and the findings file merges a second report of it

Scenario: a stack item replaces its generic one
  Given mochi-react is installed and a .tsx change adds an icon-only Fluent Button
  When select-reviewers matches the items
  Then the area gets a11y.fluent-name and not a11y.name

Scenario: an unreadable stack plugin is skipped
  Given a registry entry whose stack module cannot be read
  When pick-standards or select-reviewers runs
  Then it warns with the plugin's name and goes on without that plugin's conventions or items

Scenario: the audit is voted before the pick
  Given /mochi:refactor on an area with a test that cannot fail
  When the audit runs
  Then finders in audit mode report it with class tests.cannot-fail, verifiers vote on it, and the audit file shows it as confirmed before the user picks candidates
```

Plus this checklist:

- [ ] The test, data, hygiene, markup a11y and correctness reviewer agents, and the stack plugins' a11y, conventions and API contract reviewer agents, are gone, and so is the skill text that picks them.
- [ ] Each check of those agents is in the finder's prompt, an item, the security reviewer's prompt, or the tidier and the gate (the table below). Only style and cleanup findings are dropped.
- [ ] No item body names a persona.

## Approach

Existing solution: change. `select-reviewers.mjs` already reads `checklist/items.json` from mochi (`CORE_ITEMS`) and from each registry entry's `checklist`. It also matches `paths`, `added`, `surfaces`, `stack` and `always`, applies `replaces` and the 12-item cap, and gives each area its `items` (`select-reviewers.mjs:455-520`). `register.mjs` already writes `checklist` when the plugin has `checklist/items.json`. The finder already takes `items` (`agents/finder.md:27`). What is missing is the items themselves, the agents' removal, and the audit.

### Part 1: items and matching

**The items.** About 50 items, each a line in `checklist/items.json` and a Markdown body with **Check**, **Evidence**, **Important when** and **Why**:

- mochi: 27 items under `tests.*` (7), `data.*` (6), `perf.*` (3), `code.*` and `docs.*` (4), and `a11y.*` (7).
- mochi-react: 12 items under `a11y.fluent-*` (3, each replacing its generic item) and `conv.react-*` (9).
- mochi-python: 16 items under `conv.py-*` (9) and `api.*` (7). The contract's ten API checks become seven: status codes with problem+json, naming with schema shape, and the spec with its freshness. That way one router change stays nearer the cap.
- Every `for:` is `finder` and `audit`, except the four docs and dead-code items, which are `finder` only (an audit has no claim to check), and the nits.
- Triggers lean on `added` regexes over broad paths. No item has a stack-only trigger, because one would match every area of the stack.
- The body of a convention item points at the section of the convention skill that holds the rule, so the rule keeps one home.

**Matching changes in select-reviewers.**
- `trigger.removed`: regexes on removed lines (`removedLines` is already read), for `tests.bent-test`, which needs to see an assertion that was taken out.
- A one-file area over the cap: today it is never split (`select-reviewers.mjs:506`). It now splits its items in two, and each half goes to its own finders on the same file. Items keep their file order, important before nit.
- A registry entry whose `stack` module or `items.json` can't be read (EPERM under eval, a plugin folder another sandbox hides) is skipped with a warning that names the plugin. The same holds in `pick-standards`, which today exits 1 there.
- The agent budget: the test and hygiene reviewers are no longer agents, so the count is each area's finders plus its security reviewer. `--extra` and the picks text go away.

**Quick depth.** One finder with the area's matching items. The two checklist paths that the quick finder gets today become the items they now are.

**Where each check goes.** The finder's prompt keeps logic, error paths, state across awaits, resource lifecycle and copied logic (correctness reviewer lines 21-45, already in `finder.md:57-73`). It also gets four lines that no item can carry:
- the after-tidy scoping that the hygiene reviewer's section gave (`finder.md:46-47` points at it);
- the user's own text is not held to mochi's writing rules (hygiene 74-76);
- a `warn`-level lint rule that the project set is still a finding (React and Python conventions 33-37);
- an a11y finding names its WCAG criterion in `claim` (markup 55).

The security reviewer gets one line from the API contract reviewer (line 56: a token read from a query string or a body). The tidier's section 3 gets rename leftovers and debug output (hygiene 55-59), which it lacks today. Dead code, the grep sweep, comment style, scaffolding, file size and structure stay with the tidier and the gate, where they are already (tidier 76-102). Everything else becomes the item that the table names.

| Agent section | Goes to |
|---|---|
| correctness 21-30, 41-45 | finder's prompt (already) |
| correctness 31-34 | security reviewer (already) |
| correctness 35-37, 38-40 | `code.single-responsibility` (nit); `perf.n-plus-one`, `perf.unbounded-growth`, `perf.repeated-work` (`data.fan-out` replaces `perf.n-plus-one`) |
| test 23-42 | `tests.unprotected-behaviour`, `tests.cannot-fail`, `tests.unprotected-guard`, `tests.bent-test`, `tests.flake-source`, `tests.structural` (nit), `tests.excess-cost` (nit) |
| data 23-39, 41-58 | the six `data.*` items, with the evidence and severity rules in their bodies. EXPLAIN stays "not run", as the read-only roles run no project command |
| hygiene 22-27, 37-39, 45-48, 58-59 | tidier and gate (already, plus rename leftovers and debug output) |
| hygiene 34-36, 40-44, 80-81 | `code.looks-wired-but-dead`, whose body keeps "an export of a published package is public API" |
| hygiene 48-57 | `docs.comment-false`, `docs.claim-false` |
| markup 21-38, 48-49 | `a11y.name`, `a11y.error-link`, `a11y.announcement`, `a11y.focus`, `a11y.order`, `a11y.colour-only`, `a11y.grouping` |
| React a11y 21-38 | `a11y.fluent-name`, `a11y.fluent-announcement`, `a11y.fluent-focus` (each replaces its generic item); colour and order stay generic |
| React conventions 38-62, 72-79, 89 | nine `conv.react-*` items; shape, barrels, naming and size stay with the tidier |
| Python conventions 39-77 | nine `conv.py-*` items; size stays with the tidier |
| API contract 31-61 | seven `api.*` items; line 56 goes to the security reviewer, and line 61 is already in it |

**Classes.** `classes.md` gets one line: a finding's class is an item ID from its request, or a class from the list. The list keeps the bug classes for findings that no item names.

**Retired files.**
- Nine agent files: `agents/{correctness,test,data,hygiene,markup-a11y}-reviewer.md` in mochi (deleted in part 2, slice 8, as refactor launches them until then), and the stack plugins' `a11y-reviewer.md` and `conventions-reviewer.md` in mochi-react, and `conventions-reviewer.md` and `api-contract-reviewer.md` in mochi-python (deleted in part 1).
- The review skill's "domain reviewers" paragraph, and refactor's reviewer list (part 2).
- kit-rules' agent and grader references follow.

**Evals.**
- Six mochi cases call a retired agent directly, and eight review cases grade a domain reviewer's run or its file in a finder's `items`.
- The review cases change their graders. "ran the data reviewer" becomes "the finder request lists `data.index-use`", by a trace regex on the request's `items`.
- The direct cases become review cases graded on the finding's class: `a11y-fallback-flags-an-error-on-both-fields`, `correctness-flags-an-inherited-flaw`, `hygiene-flags-a-false-claim-in-a-doc`, `tests-flags-setup-that-supplies-the-result`. Their fixtures move the file into a branch.
- `hygiene-runs-the-project-tool` and `hygiene-sweeps-without-a-tool` are tidier work now. They are retired, and the tidy cases cover dead code.
- `review-runs-a-stack-reviewer-whose-condition-holds` and its stub plugin of agents are retired, with stack reviewer agents.
- The eleven mochi-react and mochi-python cases that call their agents directly are retired. A stack plugin's case loads only that plugin, which has no review to run its items. Under eval, Bash can't read a second plugin's files, so a mochi case can't read a stack plugin's `items.json` either (the stack tidy case of the previous change showed it). Stack items rest on unit tests: each trigger matches its fixture diff, `replaces` wins, and each body exists and names no persona.

### Part 2: refactor's audit

- `findings-file init --kind audit`: the file is `REF-<date>-<area-slug>.json` with its rendered `.md`. It has no base and no rounds of a diff, and the same merge, candidates, vote and answer commands as a review.
  - A `candidate` command records a group the coordinator decides: title, finding IDs, cost today, files, pinning tests (covered, partly, none) and size S, M or L. `render` writes the Candidates, Bugs and Later sections that the audit file has today.
  - An old Markdown-only `REF-*.md` has no JSON to resume from. init says so in one line and starts a new audit next to it.
- `select-reviewers --audit <path>...`:
  - The area's tracked files (`git ls-files`) take the place of the diff. Every line of a file counts as added, for `added` triggers.
  - Only `for: audit` items match.
  - Depth is standard, with the same models, budget and trust boundaries, so the security reviewer runs where the files reach one.
- The finder's `mode: audit` reads the files as they stand, with no diff. The verifier takes a claim whose evidence is a file line, not a diff line, and its request has no `diff`.
- The refactor skill: step 2 runs `findings-file init --kind audit`, and step 3 runs `select-reviewers --audit`, the finders and the security reviewer. Step 4 runs the vote and then the grouping into candidates, through `findings-file candidate`, before the pick. Step 5 (plans) and step 6 (hand-over) stay as they are. The coordinator no longer confirms findings by hand: the vote does.
- Evals: `refactor-audit-stops-for-a-pick`, `refactor-lists-bugs-apart` and `refactor-resumes-from-the-audit` move to the JSON audit file. The resume case gets an audit file in the new format.

### Revisions after the challenge

- **Part 1 builds on its own.** It deletes only the four stack plugin agents, which nothing in part 1 still launches by name. The five mochi agents that refactor launches are deleted in part 2 (slice 8), with refactor's new step 3. Each grader edit lands in the slice of its deletion, so kit-rules is green after every slice.
- **Dead code.** Review stops running the project's `Dead-code check`. The finder's `dead-code` param and the small-change case's dead-code graders go: the tidier and the gate own dead code. In part 2, refactor's audit gives the check's output to the audit finders, as input to `code.dead-code` (confirm that each item has no caller).
- **The unreadable-entry skip lives in `readRegistry`, per entry.** An entry whose `root`, `stack` or `skill-frontmatter.mjs` can't be resolved or stat'ed is skipped with a warning that names its plugin, and the other entries still load. role-caller then no longer drops every entry when one throws. pick-standards also catches an `import()` that throws, per entry. select-reviewers guards its read of an entry's `items.json` (`select-reviewers.mjs:468`). Tests: an import that throws, and two entries where one survives.
- **The API items:** `api.breaking-change` (31-34), `api.spec` (35-40 and 57: the spec matches the code, is current, and documents the auth scheme), `api.naming` (41-42, and the schema shape 49-51, nit), `api.status-and-errors` (43-48 and 58: status codes, problem+json, `429` with `Retry-After`), `api.pagination` (52-53), `api.idempotency` (54-55), `api.operations` (59-60: a liveness check with no I/O, a readiness check with a timeout, the request id kept). Line 56 goes to the security reviewer, and line 61 is already there.
- **The one-file split** spreads the matched items over ceil(n/12) groups, important first. Each group gets the preset's finders, and only the first group gets the security reviewer.
- **The four direct mochi cases** (a11y-fallback, correctness, hygiene's false claim, the test setup case) call agents that part 1 keeps for refactor, so they are converted in part 2, slice 8, with those agents' deletion. Part 1 changes only the review cases whose graders assume that review launches a domain reviewer, and renames `review-runs-the-data-reviewer-on-a-query` to `review-gives-the-data-items-on-a-query`.
- **The eval list** adds `review-grades-a-rare-guard-as-minor`, `review-proves-a-test-that-cannot-fail`, `review-sends-a-small-change-to-one-finder` and `review-scopes-hygiene-after-tidy`, whose graders match `test-reviewer.md` or `hygiene-reviewer.md` in the finder's `items`.
- **Docs that no test reads** go in slice 4: README's agent table and its line 46, `docs/workflows.md:375-380`, the `review_agents` description in mochi's `plugin.json`, and the stack plugins' `plugin.json` and `marketplace.json` descriptions.
- **Part 2: candidates come from the finder in `mode: audit`.** The coordinator's own pass with the tidier's checks goes. In audit mode, the finder's no-cleanup rule does not apply.
  - New `for: audit` items carry the structural classes: `code.duplication`, `code.shotgun-surgery`, `code.naming`, `code.file-size` and `code.dead-code`.
  - The docs, dead-code and nit items (`tests.structural`, `tests.excess-cost`, `code.single-responsibility`) get `for: audit` too: a comment or a README that lies about the code as it stands is an audit finding.
  - `refactor-audit-stops-for-a-pick` keeps its duplication candidate through `code.duplication`.
- **Part 2: `--audit` keeps an area whole.** It spreads the area's matched audit items over ceil(n/12) groups, one finder set per group, and never splits by files. The budget counts the groups. A test audits a 20-file fixture against the real items and asserts the agent count.
- **Part 2: audit votes and the render.** Audit verifiers tag only `important` or `nit`. `render` puts a finding of a bug class (the `bug.*` classes, and the items whose hint is a bug: `data.*`, `perf.*`, `tests.unprotected-*`, `a11y.*` when important) under `## Bugs, for /mochi:fix-bug`. A grouped candidate goes under `## Candidates`, and the rest under `## Later`.
- **Update note:** an old Markdown `REF` file that restarts as a new audit loses its `[p]`, `[x]` and `[~]` states. The release's `### Update` section says so.

## Data flow

1. At session start, a stack plugin's `register.mjs` writes its entry with `checklist` (as today).
2. `select-reviewers` reads mochi's items and each readable entry's items. It matches each area's diff (or its files, with `--audit`), applies `replaces`, splits over the cap, and prints `items` and `roles`.
3. The coordinator gives each finder its area's item bodies. The finder cites an item ID as `class`.
4. `findings-file merge` and `vote` work as they do today, and for an audit, `candidate` and `render` write the audit file.

## Verified facts

- select-reviewers already reads `checklist/items.json` from mochi and the registry, matches the triggers, applies `replaces`, and splits an area over 12 items unless it has one file (`plugins/mochi/skills/review/scripts/select-reviewers.mjs:455-520`). It already reads removed lines (`:49`, `:312`). No `items.json` exists in any plugin.
- The finder takes `items` and `mode` (`audit` is reserved for refactor) (`plugins/mochi/agents/finder.md:23-27`). The verifier takes a `diff` (`agents/verifier.md:26`).
- A stack plugin has no stack name: `appliesTo(dir, requires)` decides (mochi-react `scripts/stack.mjs:23-35`, mochi-python `scripts/stack.mjs:92-103`). So `trigger.stack` is a flag that runs that check, and its value is only a label.
- `classes.md` says that a class is from its list, never a new one. findings-file does not check it (`skills/review/assets/classes.md:1-8`).
- 18 eval cases name a retiring agent: 7 in mochi and 11 in the stack plugins (`git grep` of the agent names under `plugins/*/evals`).
- Under `claude plugin eval`, Bash can't read a second loaded plugin's folder: `pick-standards: EPERM … lstat …/eval-stubs/react-stack/scripts/stack.mjs`, in two runs on 2026-12-18 (the previous change's tidy case).
- The refactor audit is a Markdown file that the coordinator writes, with reviewers launched by name (`skills/refactor/SKILL.md:33-80`).

## Tests

- Items, run on every plugin: each item has the fields, a body that exists, the four sections, and no persona name. Each `replaces` names an item that exists. Each trigger regex compiles. No item has a stack-only trigger.
- Triggers, on fixture diffs:
  - a query in `server/db/` gets the data items;
  - a test file whose assertion was removed gets `tests.bent-test` (`trigger.removed`);
  - an icon-only Fluent Button gets `a11y.fluent-name` and not `a11y.name`;
  - a FastAPI router gets the `api.*` items.
- The one-file split over the cap: two halves, each at most 12 items, important first.
- Unreadable entries: select-reviewers and pick-standards skip an entry whose module can't be read (a folder with mode 000), warn with its name, and keep the other entries.
- Budget: the count is finders plus security, and `--extra` is gone.
- Part 2:
  - `findings-file init --kind audit`, `candidate` and `render` (the Candidates, Bugs and Later sections);
  - an old Markdown-only `REF` file;
  - `select-reviewers --audit` on a folder's files, with only audit items and `added` triggers on whole files;
  - the verifier with no `diff`.
- Smoke evals (one run each on the final commit, git archive):
  - Part 1: a review whose diff adds a query that no index serves. The finder request lists `data.index-use`, and the findings file has a finding of that class.
  - Part 2: a refactor audit of a folder with a test that cannot fail. The finding is voted before the pick stop.
  - The core items carry the smoke cases, because stack items can't be read under eval.

## Slices

**Part 1: items and matching** (branch `feat/checklist-items`, on `feat/state-layout`)

1. Core items (~600 lines): `plugins/mochi/checklist/items.json` and 27 bodies — tests: the item rules test, the core trigger tests.
2. Stack items (~450 lines): mochi-react's 12 and mochi-python's 16 items and bodies — tests: the stack trigger tests, the replaces test.
3. Matching (~150 lines): `trigger.removed`, the one-file split, skipping an unreadable entry in select-reviewers and pick-standards, and the budget without `--extra` — tests: those unit tests.
4. Roles and skill text (~300 lines): the finder's four lines, the security line, the tidier's two lines, and `classes.md`. Review drops the domain reviewers and the Dead-code check, and passes item bodies; quick depth uses the items. The four stack plugin agents are removed with their eleven cases, and the untested docs follow — tests: kit-rules, skill-map, and the role and guard tests that named those agents.
5. Evals (~300 lines): the eight review cases' graders, the four converted cases, and the retired stub case — tests: graders.test, kit-rules.

**Part 2: refactor's audit** (stacked on part 1)

6. findings-file audit kind (~200 lines): `--kind audit`, `candidate`, `render`, and an old REF file — tests: findings-file.
7. select-reviewers `--audit`, finder and verifier audit mode (~150 lines) — tests: select-reviewers.
8. The refactor skill and its evals (~250 lines), the audit structural items, and the five mochi agents and their two hygiene dead-code cases removed — tests: kit-rules, the refactor cases.

## Risks and open questions

- Ships: together, as two stacked pull requests, part 1 first.
- Behaviour change: the domain reviewer agents are gone. A user who named one in a request gets a review with items instead. The release's `### Update` section says so.
- Decided: the eleven stack-plugin eval cases are retired, and their items rest on unit tests, because no case can run a stack item under eval today. The stack reviewer agents are not kept alongside. Part 1's pull request names the gap: under eval, a case can't read a second plugin's files.
- Decided: the four direct mochi cases become review cases on a branch; the two hygiene dead-code cases and the stack-reviewer stub case are retired.
- Items that are too broad would flood every finder. The trigger tests pin each item to the fixtures that should match and one that shouldn't.

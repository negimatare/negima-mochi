# Workflows

This document gives the steps of each `/mochi:*` command, and the points where
each command stops for your decision. For an overview, see the
[README](../README.md).

- [`/mochi:setup-project`](#mochisetup-project)
- [`/mochi:build`](#mochibuild)
- [`/mochi:split`](#mochisplit)
- [`/mochi:refactor`](#mochirefactor)
- [`/mochi:fix-bug`](#mochifix-bug)
- [`/mochi:review`](#mochireview)
  - [Grades](#grades)
- [`/mochi:pr`](#mochipr)
- [Branches and commits](#branches-and-commits)
- [A frontend and a backend in one repository](#a-frontend-and-a-backend-in-one-repository)

## `/mochi:setup-project`

Run this command one time for each project or package. Run it again when the
tools of the project change.

1. **Read.** The command reads these items:
   - The stack and the lockfile.
   - The typecheck, lint and test commands.
   - The instructions in the parent folders.
   - The rules of the applicable stack plugin.
   - The CI jobs in `.github/workflows/` that run on `pull_request`.
2. **Ask.** It asks a maximum of four questions about the data that the code
   cannot give. Examples are decisions that a new team member can get wrong,
   or areas that a different team owns.
3. **Write.** It shows you a short `CLAUDE.md`. When you agree, it writes the
   file. The file contains only the data that is specific to the project. It
   does not repeat the rules of the plugins.
4. **Check.** It runs each command in the file, to make sure that the command
   works.
5. **Review rules.** It shows you a draft `REVIEW.md` for the repository
   root. When you agree, it writes the file. See "Review rules" below.

**CI before a push.** A push to an open pull request runs the CI jobs again.
To find a failure before that, setup writes a "Before a push to an open PR"
list in `CLAUDE.md`:

- The list has the local commands of the `pull_request` jobs that the
  verification commands do not already run.
- It does not have deploy steps, or steps that need a secret or a service.
  Setup names each job that cannot run locally.
- Before each push of `/mochi:pr`, and before a commit push to a branch
  with an open pull request, Claude runs the verification commands and this
  list. When a command fails, Claude does not push, and it names the
  command. You can still tell Claude to push. Without `gh`, the committer
  cannot see the pull request, unless you say that it is open: Claude says
  so, and pushes without the list.

**Lint presets.** When a stack plugin ships a lint preset, setup proposes it
first. For ESLint, it copies the preset beside your config and spreads it
there. It then adds an import from one feature slice into another, and
checks that lint reports it. When lint does not, setup removes the preset
again and stops. For Ruff, it runs the preset's rules once without a write,
then merges them into the file that Ruff uses. Ruff has no warnings: you
select, for each rule that the current code breaks, to turn it on with an
ignore for each such file, or to leave it out.

**Lint rules.** When a stack plugin needs a lint rule that is not in its
preset and not in the project, setup proposes the rule. First, it runs lint with the rule and
tells you the number of violations in the current code:

- If there are no violations, it proposes the rule as an error.
- If there are violations, you select one of two options:
  - An error, with a commented override for each file that breaks the rule
    now. New code must obey the rule, and lint continues to pass.
  - A warning.

**Dead code.** The compiler and the linter find unused code only inside a single file.
To find exports, files and dependencies that nothing uses, setup looks for
knip (TypeScript and JavaScript) or vulture (Python):

- When the project does not have the tool for its stack, setup proposes it as
  a pinned dev dependency. The configuration gives the entry points and the
  framework decorators that the tool cannot find without help.
- The command is in a "Dead-code check" section of `CLAUDE.md`.
- Reviews and audits run this command. Verification does not run it, so dead
  code that is already in the project does not stop a commit.
- The kit always runs the installed copy of the tool. It never uses `npx` or
  `uvx`.

**Review rules.** A review reads `REVIEW.md` from the base branch, so the
file applies to a change only after the file is merged. It has three
sections:

- **What failure looks like**: for each area of the code, what a mistake
  costs the user. The reviewers judge their findings by it.
- **Sensitive paths**: each change to these paths gets the deepest review
  that your `review_depth` option allows: a Deep review, the one with the
  most reviewers, when it is set to `deep`. Setup proposes only paths where a mistake
  costs money or data, the migrations, and the release and deploy
  workflows. The review finds trust boundaries, such as auth and routes,
  without this list.
- **Skip**: generated or vendored files, such as snapshots. The review
  always skips lockfiles, minified files, source maps and the files that
  `.gitattributes` marks as generated.

Setup does not repeat the rules that the kit already sets, such as the
maximum number of nits. For a package, setup proposes the lines for the
root `REVIEW.md`.

**Repositories with many packages.** Each folder with its own manifest
(`package.json`, `pyproject.toml`, `go.mod`) gets its own `CLAUDE.md`:

```
/mochi:setup-project apps/web
/mochi:setup-project services/api
```

A `CLAUDE.md` higher in the tree always loads too. When it describes a
different app or stack, setup adds a "Scope override" section. This section
lists the instructions from the parent that do not apply. The override applies only to
Claude. If CI also enforces one of those rules, setup tells you to change the
scope of the rule at its source.

Start Claude at the root of the repository, where the plugins are installed.
Do this also for a change in one package. The `CLAUDE.md` of the package loads
when Claude reads the files of the package.

## `/mochi:build`

```
/mochi:build add a CSV export to the orders page; reuse the existing date filter
```

1. **Plan.** Claude asks one round of questions. When the change edits two
   deployables, for example an API and the web app that reads it, Claude asks
   if they deploy together. When they do, the plan has no compatibility step.
   Then it writes
   `.mochi/plans/<date>-<slug>.md`, for example `.mochi/plans/20261105-csv-export.md`. The
   plan contains:
   - The problem and the acceptance scenarios.
   - The approach and the data flow.
   - The verified facts and the tests.
   - The slices and the risks.

   Before Claude adds a rule, it looks for code that already owns the rule,
   also when that code has a different name. The plan tells you if it uses that code, changes it or
   extracts it. If Claude adds its own code, the plan gives the reason. The
   bar-raiser examines the plan.

   Then Claude opens `.mochi/plans/<date>-<slug>.html`. This view shows a diagram of
   the data flow. For a change to the frontend, it also shows each changed
   screen before and after the change, with the styles of the product. **You
   approve the plan** while you look at the view.

   A small change in one location does not need a plan. Claude tells you why,
   and it builds the change as one slice.
2. **Build the slices.** A slice is one behaviour with its tests. Claude
   gives each slice to the builder (on Sonnet by default: the `build_model`
   option in the README sets it), an agent with its own context that gets
   only the slice, the plan, the project's standards and the verification
   commands. The builder does these steps:
   1. It writes the tests.
   2. It makes sure that the tests fail because the behaviour does not exist
      yet.
   3. It writes the code and runs the verification commands.

   The builder never asks you anything and never commits. When a fact of the
   plan does not hold, or the slice needs a change outside it, it stops,
   keeps its work in a patch, and Claude tells you why. When the builder is
   done, Claude does these steps:
   4. The tidier tidies the code that the slice changed, on Sonnet in its
      own context. When a tidy crosses subsystems, Claude asks you first.
   5. The committer commits the paths that git shows as changed, and pushes
      the commit. It does not run the verification commands again when the
      tree is the one that the builder verified.

   The session only coordinates: it reads the plan, the results of the
   builder, the tidier and the committer, and the output of the scripts. It
   does not read the code, so its context stays small, and the build goes on
   to the review in the same session.
3. **Review.** After the last slice, the reviewers examine every area of the
   branch in one round, and **you select the findings to fix**. Claude
   already tidied each slice, so the review looks for bugs, not for cleanup:
   the finders get the checklist items that the diff triggers, for example
   a comment or a doc that no longer agrees with the code. The review fixes
   what you select as it builds a slice: the builder judges and fixes each
   finding, the tidier tidies the fix, and the committer verifies, commits
   and pushes it. Then the next round reviews the fix.
4. **Report.** Claude tells you what it built, the commits, the tests, where
   the code differs from the plan, the follow-ups it proposes as issues
   (with each tidy across subsystems that you declined), and the manual
   checks that you must still do. The next step is `/mochi:pr`.

The plan stays in `.mochi/plans/`. You can stop after step 1 and continue later,
for example to read the plan or share it. To build it in a later session,
run:

```
/mochi:build .mochi/plans/20261105-csv-export.md
```

If the plan is too big for one pull request, divide it before you build it.
The next section tells you how.

## `/mochi:split`

```
/mochi:split .mochi/plans/20261105-order-exports.md
```

A part is a full plan with its own branch and pull request. A slice is one
commit in a plan. The plan gives an estimate of the changed lines for each slice.

The plan step proposes a split in these conditions:

- The plan has more than six slices.
- The slices change more than approximately 650 lines in total.
- The Ships line of the plan's risks says that the slices must go to
  production at different times. Examples are a service before a frontend
  that does not deploy with it, or a migration before the code that reads
  it. A plan without this line makes build ask you once, unless the plan
  already needs a split, and build writes your answer into the plan.

In these conditions, build also asks you before it builds the full plan.

1. **Propose.** Claude divides the plan by outcome, never by layer. Each part
   obeys these rules:
   - It changes something that a named person can check.
   - It works from end to end.
   - It stays useful if the later parts never ship.

   There is one exception: a backward-compatible step that must ship first
   can be its own part, for example a change to a service before its
   frontend.

   Each slice and each scenario goes to
   exactly one part. If an item fits no part, Claude shows it to you as a
   proposed removal. **You accept or change the split. You also select how
   the parts ship**: in order or stacked.
2. **Write.** Claude writes each part to a file with the date of the plan and
   the number of the part, for example
   `.mochi/plans/20261105-order-exports-1-monthly-csv.md`. The original plan becomes an index of the parts.
3. **Check part 1.** The bar-raiser examines part 1. Then Claude opens the
   view of part 1.
4. **Build in order.** Run `/mochi:build` on part 1. A later part waits
   until the team merges the part before it. When the part also waits for
   an event, for example until every mobile client has upgraded, build asks
   you once whether it happened. Before you build that part, the
   bar-raiser examines it again, because the code below it changed.

**Stacked parts.** Select stacked parts when you want a review of part 2 while
part 1 is still in review. A stacked part starts when Claude pushes the part
below it:

- Build makes a branch from the branch of the part below.
- The review examines only the new commits.
- Build gives you `/mochi:pr <branch below>`. The pull request then targets
  the part below, and it tells reviewers to merge that part first.

Merge the parts from the bottom to the top. After each merge, run
`/mochi:pr` on the branch of the next part. This command rebases the branch
onto the default branch and runs the checks. Then it asks for your approval
before it force-pushes. It also restacks a part when the part below it gets
new commits during the review.

**With `gh stack`.** Install the
[`gh stack`](https://github.com/github/gh-stack) extension with
`gh extension install github/gh-stack`, and log in to `gh`. Then
`/mochi:pr` puts each stacked pull request in a local stack, and links the
stack on GitHub. A restack rebases all the parts with `gh stack rebase`.
Claude runs the checks on each part, asks you one time, and pushes all the
parts with `gh stack push`. Without `gh stack`, Claude restacks one branch
at a time with git. When another part is already stacked on the same base,
that branch also restacks with git.

When another person pushed commits to the branch, Claude shows them and
restacks nothing, so that the force-push does not delete them.

**A bug in a part below.** You run `/mochi:review` on a part, and a finding
is in code that an unmerged part below added. Then Claude fixes it on the
branch of that part, so that each pull request is correct when it merges.
Claude asks before it changes to that branch. Then it rebases the part above
onto the fix. It pushes nothing: run `/mochi:pr` to push the two branches.
A fix round starts only on a clean tree: when you have uncommitted changes,
Claude asks first whether to commit them, or to stop. In the review of a build, the fix stays on the part that
build builds, and Claude tells you which part had the bug.

## `/mochi:refactor`

Build tidies the code that its change touches. To improve code that no change
touches, start from the area and tell Claude the problem:

```
/mochi:refactor api/billing; pricing changes keep breaking refunds
```

1. **Audit.** The review's finders examine the full area as it stands,
   with the checklist items that its files trigger, plus the audit's own:
   duplication, shotgun surgery, naming, file size and dead code. They
   compare it with your `CLAUDE.md`, the stack conventions and the
   principles. A security reviewer checks each trust boundary, and
   verifiers vote on each finding before you see it.
2. **Candidates.** The findings become refactor candidates. Each candidate
   gives these items:
   - Its cost to the team now.
   - The files that it touches.
   - How well tests protect it.
   - Its size.

   Claude puts the bugs that it finds in a separate list, for
   `/mochi:fix-bug`. Each item has a [grade](#grades). **You select the
   candidates.** Claude saves the audit in `.mochi/reviews/REF-<date>-<area>.md`:

   ```markdown
   Open: 🔴 1 · 🟠 1 · 🟡 1 · 🔵 0

   ## Bugs, for /mochi:fix-bug
   - 🔴 Critical  api/billing/refund.py:88 — Partial refunds round in the customer's disfavour.

   ## Candidates
   - [ ] R-1 🟠 High · M    Discount rules live in three handlers — each pricing change edits all three. Pinning: partly.
   - [ ] R-2 🟡 Medium · S  invoice.py is 640 lines with two concepts. Pinning: covered.
   ```

3. **Plan.** Claude writes one plan for each independent group of
   candidates. Each plan says "behaviour must not change" and gives the tests
   that pin that behaviour. **You approve each plan.**
4. **Build.** Run `/mochi:build .mochi/plans/<date>-<slug>.md` for each plan, one
   plan at a time. Build first writes the tests that pin the behaviour, if
   they are not there yet. It makes sure that they pass on the current code. Then it refactors
   one slice at a time, and the tests must continue to pass.

## `/mochi:fix-bug`

```
/mochi:fix-bug saving a profile with an empty name returns 500 instead of a validation error
```

1. **Clarify.** Claude asks one time for the data that the report does not
   give: the steps, the expected and the actual behaviour, and the location.
2. **Find the cause.** Claude follows the code that really runs, from the
   entry point of the app.
3. **Reproduce.** Claude writes a test that fails because of the bug. If two
   attempts fail, Claude adds temporary log statements and asks you to reproduce the
   bug.
4. **Report.** Claude tells you the cause and the proposed fix. **You
   decide**, unless your request already asked for the fix. If the fix
   changes more than one location or changes what the user sees, Claude
   tells you and recommends `/mochi:build`.
5. **Fix.** Claude makes one minimal change. It commits the change and pushes
   it to a feature branch.

## `/mochi:review`

```
/mochi:review 1234 skip infra/; api/ already reviewed except auth.py
```

This command reviews a pull request, a branch or uncommitted work. Without
arguments, it reviews the current branch and its uncommitted changes. Claude
compares a pull request with its base branch, not with the default branch.
This also applies to a branch that has an open pull request.

A script decides how deep to review, from the size of the change and the
trust boundaries it reaches: **quick**, **standard** or **deep**. It also
divides the change by stack, for example "Python, api/" and "React, web/".
Claude says which depth it chose and why. To change it, ask for a quick, a
full or a deep review. Your `review_depth` option (standard by default)
caps the depth that the script chooses, and Claude says when a sensitive
path or a trust boundary would have made it deeper. `review_models` and
`review_agents` set the models and the number of agents in a round: see
the README.

All areas are reviewed in one round, by these roles:

- **Finders** look for bugs: logic, error paths, state across `await`,
  resources that other code still holds, copied flaws, and claims that are
  not true. Each finder works alone, and with `review_models` set to
  `balanced` or `thorough` the finders use different models, so that one
  model's blind spot does not hide a bug. With `cheap`, the default, they
  all run on Sonnet, at different efforts. A standard review has
  two finders, a deep review three, a quick review one.
- **Checklist items**: each finder of an area gets the checklist items that
  the area's diff triggers, by its paths or its added or removed lines:
  tests, data, performance, false claims, accessibility, and the items of
  the applicable stack plugin, at every depth. A stack item replaces the
  generic item it names, for example Fluent's control names over the
  generic accessible name. An area of more than 12 important items is split,
  by its files or, for one file, by its items; nit items never split an area.
- **A security reviewer**, on a strong model, for an area that reaches a
  trust boundary (database access, auth or a permission check, a route,
  request input, a file read or write, an outbound request, a published
  package) and
  for each area of a deep review. Its findings block the merge, and only
  you can skip one.
- **Verifiers** vote on each finding. A verifier sees only the claim, the
  code and the evidence, not how the finder found it. In a standard review,
  two of three must confirm a finding; a finding that two finders found on
  their own needs one vote. A refuted finding does not reach you. When a
  finding says that a test cannot fail, the verifier proves it with a
  mutant: it changes the code in a copy and runs the test.

- **A spec check**, when the change has a spec: the ticket, URL or file that
  you name, or the issue, ticket or document that the pull request links. One
  finder checks the whole change, and says for each requirement whether it is
  met, missing or different. Missing and different ones become findings, and
  the verifiers vote on them. When there is no spec, or Claude cannot read
  it, the report says so and the review goes on.

The project's lint and typecheck run first. A failure on a changed line is a
finding of its own, and the roles do not report it again.

Each finding has a tag:

| Tag | Description |
|---|---|
| Important | Wrong behaviour, data loss, a security hole, a crash, or a behaviour that matters left without a test. It blocks the merge. |
| Nit | An optional improvement. At most 3 for each round, and 2 more about conventions on a colleague's pull request. |
| Pre-existing | A bug that was there before the change, and that the change does not make reachable. Claude proposes it as an issue for later. |

The report shows the Important findings first, the security ones at the
top. **You select the findings to fix.** After the fixes, a new round
reviews only the new commits, with the earlier findings, so that no finding
comes back. A review has at most 3 rounds.

A script keeps the findings in `.mochi/reviews/REV-<date>-<pr number>.json`, and
writes `.mochi/reviews/REV-<date>-<pr number>.md` for you to read, so that a later
session can continue the review. Before the pull request exists, the files
use the branch name in place of the number. A finding that you skip stays
skipped in later rounds, unless the new finding has a higher tag.

When your branch is behind the pull request or its upstream, Claude tells
you. It asks before it pulls.

For a pull request, Claude offers to post the open findings as inline
comments. **You approve the comments** before Claude posts them. A finding
with no line in the pull request's diff, for example a missing requirement,
goes in the text of the review.

A package can have its own manifest but no `CLAUDE.md`. Then the review tells
you, and it recommends `/mochi:setup-project` first, because the instructions
above the package can be for a different app.

Build does the review step itself. Use `/mochi:review` alone for work that
build did not make, for example a pull request from a team member. To examine
code without a change, use `/mochi:refactor`.

**A colleague's pull request.** When the author is not you, or `gh` cannot
say who you are, three things change:

- The finders also look at the conventions of the codebase: a rule that the
  repository wrote down, or a pattern that it clearly follows. Each such
  finding cites the rule or two examples, and a script checks that they exist.
- The review ends with the offer to post the findings, not to fix them.
- Claude makes the edits when you ask for them. It commits them, and asks one
  time before it pushes to the colleague's branch. When it cannot push, for
  example to a fork that does not allow it, it offers the comments.

Lint, typecheck and the tests that prove a finding run as on your own change.

### Grades

Refactor audits give a grade to each finding. The grade comes from the
consequence of the finding:

| Grade | Description | In a refactor audit |
|---|---|---|
| 🔴 Critical | A security hole, data loss, or a crash or wrong result on a path that most users take. | Bugs only |
| 🟠 High | Wrong behaviour on a narrower path, an important behaviour without a test, or code that gives a wrong idea. | Bugs, and candidates that make a bug likely in data, money or access, or that make each change more difficult |
| 🟡 Medium | Real risk or debt that breaks nothing now. | Other candidates |
| 🔵 Minor | Optional improvement. | The "later" list |

The audit file starts with the number of open findings for each grade, for
example `Open: 🔴 0 · 🟠 2 · 🟡 5 · 🔵 3`.

## `/mochi:pr`

The PR writer writes the title and the body of the pull request from the
final diff. It runs on Haiku in a separate context, and a script checks its
title by the commit header rules and its body for filler words, emoji, the
template's sections and the footer. The writer rewrites a title or a body
that fails, at most two times; then the command shows you the problems. It never posts
or asks you anything: the command shows you its draft. The body fills the
template `skills/pr/assets/pr-body.md`, which has two sections: a
TL;DR and the reasons. The reasons include each location where the code is
different from the plan, and why. A Screenshots table follows when you give
images. The pull request template of your repository wins over these
sections. A footer at the end of each body names Negima Mochi and Claude
Code.

The command lists candidate self-review comments, one line for each open
decision or difference from the plan that shows at one line. It writes only
the comments that you select. When an Important review finding is still open,
Claude offers to fix it before the pull request opens. If you decline, the
reasons name the gap.

When the diff changes markup or styles, Claude asks you for a before and an
after screenshot. Make sure that the images show no customer data. With the
images, the body gets a Before and After table, and `gh` uploads the files.

The writer and Claude write the body and the comments in STE. **You approve the body and
select the comments.** Then the command opens the pull request as a draft. It
marks the pull request as ready only when you tell it to.

On the branch of a stacked part, the pull request targets the part below. The
command restacks the branch when the part below changes or merges, as
[stacked parts](#mochisplit) describes.

## Branches and commits

- Build and fix-bug commit through one internal step. For each build slice,
  the commit is the paths that git shows as changed. Otherwise the session
  groups the changes by concern, and chooses the files and the reason for
  each commit. Then it gives each commit to the committer, which runs on
  Haiku in a separate context. The committer pulls first and adds the files
  by explicit path. Then it runs the verification commands. It writes a
  Conventional Commits message that gives the reason for the change, in
  STE. A commit guideline in your `CLAUDE.md` wins.
- A script checks each message before the commit: the format, no past or
  `-ing` verb first, and no vague subject ("fix bug"), filler word
  ("leverage") or emoji. The committer rewrites a message that fails, at most
  two times. Then Claude shows you the problems and the last message, and
  commits it when you agree. With a commit guideline in your `CLAUDE.md`, the
  script checks only for vague and filler words.
- The committer never asks you anything. A rebase conflict, a failed check or
  a rejected push comes back to the session, which tells you. Each commit
  leaves its request and its result in `.mochi/runs/`, a folder that git
  ignores by itself.
- On the default branch, the first commit makes a feature branch with the
  name `<type>/<slug>`, for example `feat/csv-export`. For a stacked part, the
  first commit makes the branch from the part below.
- Claude never pushes to the default branch. It force-pushes only the branch
  of a stacked part, and only when you agree to a restack.
- Before a push to a branch with an open pull request, Claude runs the
  "Before a push to an open PR" list of your `CLAUDE.md`, with the
  verification commands. A failure stops the push. Without `gh`, Claude
  cannot see the pull request: it says so, and pushes without the list.
- To commit changes that you made yourself, ask Claude to commit them. The
  same rules apply. Claude pushes only when you ask.

## A frontend and a backend in one repository

In this example, a repository has a React + Fluent UI frontend in `apps/web`
and a FastAPI backend in `services/api`. Its root `CLAUDE.md` describes a
different app.

```bash
# From the repository root
claude plugin install mochi@negima-mochi --scope local
claude plugin install mochi-react@negima-mochi --scope local
claude plugin install mochi-python@negima-mochi --scope local
claude
```

```
/mochi:setup-project apps/web
/mochi:setup-project services/api
/mochi:refactor apps/web/src/features/checkout; every cart change breaks the summary
/mochi:build .mochi/plans/20261105-checkout-cart-state.md
/mochi:pr
```

During setup, confirm the parts of the root `CLAUDE.md` that do not apply to
each package.

- In `apps/web`, the `mochi-react` hooks lint each edit and run `typecheck`
  and `test`. The React checklist items join the review when the diff
  triggers them.
- In `services/api`, the `mochi-python` hooks run Ruff on each edit. They also
  run the type checker, import-linter and pytest from the virtualenv of the
  package. The Python checklist items join the review when the diff
  triggers them; the API contract items, when the change touches the API.

The hooks of each plugin do not touch the other package.

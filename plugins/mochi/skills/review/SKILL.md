---
name: review
description: Review a change (a PR, a branch, or uncommitted work) as one system — a script decides the depth, the areas and the roles; independent finders on mixed models and a blocking security reviewer look for bugs; verifiers vote on each finding; a script-owned findings file keeps the tags and survives across sessions. Use when the user asks to review a PR or a set of changes.
argument-hint: "[PR number | branch | nothing for the current branch] [scope notes in plain words]"
allowed-tools: Bash(node ${CLAUDE_SKILL_DIR}/scripts/review-target.mjs), Bash(node ${CLAUDE_SKILL_DIR}/scripts/review-target.mjs *), Bash(node ${CLAUDE_SKILL_DIR}/scripts/select-reviewers.mjs *), Bash(node ${CLAUDE_SKILL_DIR}/scripts/findings-file.mjs *), Bash(node ${CLAUDE_SKILL_DIR}/scripts/prove-test.mjs *), Bash(node ${CLAUDE_SKILL_DIR}/scripts/diff-lines.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/builder-model.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/pick-standards.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/verification-commands.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs *)
---

# Review

The user's arguments: `$ARGUMENTS`

Read them as plain words. They may contain: the change to review, areas or
paths out of scope, areas already reviewed, a depth ("quick", "full",
"deep"), and a feature to use as inspiration. Anything they leave out takes
the defaults below — do not ask for what has a default.

The review is one system. Scripts give the facts and keep the state:
`select-reviewers.mjs` decides the depth, the areas and the roles, and
`findings-file.mjs` owns the findings file. The roles do the judging: the
**finders** and the **security reviewer** look for bugs, and the
**verifiers** vote on each finding. Each role runs from a step folder of the
role contract (`${CLAUDE_PLUGIN_ROOT}/contract/role-contract.md`), and
replies with one line: read its `result.json`, never its reasoning. Never
review the code yourself, and never grade a finding yourself: the vote and
the findings file do.

## 1. Resolve the change

First run `node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs --start` and keep the time it prints: the cost line at the end counts the agents started since then.

When the arguments describe **code as it stands** (a folder or the whole
tree, with no change to diff), that is an audit, not a review: point the
user to `/mochi:refactor <area>` and stop.

Otherwise run
`node ${CLAUDE_SKILL_DIR}/scripts/review-target.mjs [<target>] [--base <branch>]`,
with the PR number, URL or branch name the arguments give (none for the
current branch), and `--base` when they name a base branch (a part stacked
on another one). It runs `git fetch` and prints JSON. When it exits with an
error, show the message and stop. Act on each field:

- **`kind: pr` with `gh: false`**: gh could not read the pull request:
  say so with its reason, `ghError`, and stop.
- **`base`**: the ref to diff against, for example `origin/main`. Where a
  later step says `<base>`, it means `baseBranch`, the branch name. When
  `base` is null, ask the user for the base; never assume `master` or
  `main`.
- **`checkedOut: false`**: reviewers read the working tree, so ask the user
  before running `gh pr checkout <n>` or `git switch <head>`.
- **`own`**: `true`, or a review `for a build of` a plan, is the user's own
  change. `false` (another person wrote the pull request) and `"unknown"` (gh
  could not say who the user is: say so in one line) are both **a colleague's
  pull request**: the finders also look at its conventions (step 5), and the
  fix round runs only when the user asks for the edits (step 7).
- **`behind`** above 0: stop before reviewing. Say by how many commits the
  branch is behind `upstream`, and ask in one question whether to pull first
  or review the local head. In autonomous mode, when `checkedOut` is true,
  run `git merge --ff-only <upstream>` instead, run the script again, and
  review the result; on any failure, ask. When
  `fetched` is false or `upstream` is null, say so in one line and review
  the local head without asking.
- **`uncommitted`**: on the current branch, these files are part of the
  change.
- **`ahead: 0`** on the current branch: the change is only the
  `uncommitted` files. Before splitting them into areas, ask in one question
  whether to review those files or to audit the code as it stands with
  `/mochi:refactor <area>`.

Never pull, reset, stash, or switch the user's branch without asking,
apart from the fast-forward pull of autonomous mode. Drop
every path the user put out of scope.

### The spec

The spec is what the change was asked to do. Take it from the arguments (a
ticket, a URL or a file). When they give none and the change is a pull
request, take what it links: the issues of
`gh pr view <n> --json title,body,closingIssuesReferences`, and the issue,
ticket or document that its title, its body or its branch name points to. A
link that asks for nothing (a CI run, a "see also") is not a spec.

Read it with the tool that this session has for it: `gh issue view`, a ticket
tool, a web fetch or a file read. Save the text of each one to
`$TMPDIR/review-<n>-spec-<k>.md`, from the command's output where you can, and
never shorten it. Say in one line which spec you found. One that you cannot
read is one line with the reason, and the review goes on: never stop for it.

With no spec, start no agent for it, and say in one line that specs were not
checked. When the arguments say `for a build of`, skip this part, and say
nothing: the plan is the intent.

## 2. Decide the depth, the areas and the roles

`<run>` below is the review's ID (step 3), and `<base ref>` the `base` field
of step 1, not the local base branch, which can be behind. Run

```bash
node ${CLAUDE_SKILL_DIR}/scripts/select-reviewers.mjs --base <base ref> --ceiling '${user_config.review_depth}' --models '${user_config.review_models}' --agents '${user_config.review_agents}'
```

with `--depth quick` or `--depth deep` when the user asks for one,
`--full` when the user asks for a full review, and `--spec` when step 1 read
a spec and this round checks it (step 5). Keep the three settings
flags as they are written here, in single quotes: they are the user's
plugin options, and the script takes the cheap default for a value it
cannot use. It prints JSON: the `depth` and its `reason`, the `areas` (each
with its `name`, `files`, `boundary`, `security`, `items`, `roles` and
`extra`), the `spec` check's `model` and `effort`, the `voters`, the `skipped` files, and `agents`, the round's count.
Drop every area file the user put out of scope, and an area left with no
file. Say in one line the depth and why, and the files it skipped. The
`reason` says when the user's `review_depth` capped the depth (`capped` names
the depth it held back) and when `cardinal.json` raised it over that
setting: keep that part of the line.

## 3. Resume or start the findings file

The findings file's ID is the pull request number. With no pull request
yet, it is the branch name after its `<type>/`, the slug its plan carries
(`feat/shipping-fee` gives `shipping-fee`); a branch name with no `/` is
the ID as it is (`file-downloads` gives `file-downloads`). Run, from the repository root:

`node ${CLAUDE_SKILL_DIR}/scripts/findings-file.mjs init --id <id> --base <base ref> --depth <depth> --models '${user_config.review_models}' --title "<PR or branch>"`

with `--from <branch slug>` when a pull request now exists, so a file
started on the branch moves to its number. Every later command takes the
same `--id`. The script writes `.mochi/reviews/REV-<date>-<id>.json` and its
rendered `.md`; never edit either one by hand.

When `created` is false, this is a resumed review. Its output gives the
`depth` (raised when you asked for more than it had; it never goes down),
the `rounds` and the `next-round`. Read it with
`findings-file.mjs open --id <id>`: continue from its open findings (one
`awaiting` the vote still needs it, and still blocks). An area that is not
`done` gets the whole change (step 5's `since --whole`). An area that is
`done` runs again only when the last round recorded what it reviewed and
`since` lists one of its files; when the last round recorded nothing, a
`done` area does not run again.

Mark each area with `findings-file.mjs area --id <id> "<name>" --state
current` before its round, and `--state out` for one the user put out of
scope.

## 4. Run the project's checks

In the `## Verification` block of each `CLAUDE.md` that owns a file of an
area (the nearest one above each file, each one once: a small-change area
can span several), take the typecheck and lint lines only: not
tests, builds or services. Run each from that file's folder, one time for
each `CLAUDE.md`, and write the command, its exit code and its output to
`$TMPDIR/review-<area slug>-tools.txt`. A `CLAUDE.md` with no typecheck or
lint line gives no file; say so in one line.

The review does not run the project's `Dead-code check`: dead code is the
tidier's and the gate's.

Run them on a colleague's pull request as on the user's own, with no question.
A command that fails because a package is not installed, for example one that
the change adds, is one line in the report, not a finding. Any other error in
the same output still counts as below. Ask before you install anything.

A typecheck or lint command that fails on a line that the change adds or
changes is one Important finding from the tool:

`node ${CLAUDE_SKILL_DIR}/scripts/findings-file.mjs tool --id <id> --round <n> --area "<name>" --path <path> --line <line> --claim "<tool>: <rule> (<count> problems)" --evidence "<command> exit <code>"`

for the first problem on such a line. A failure only on other lines is one
line in the report, not a finding.

When an area's package has its own manifest (`package.json`,
`pyproject.toml`, `go.mod`) but no `CLAUDE.md`, and the nearest one above it
describes another app or stack, tell the user once that the package is not
set up and suggest `/mochi:setup-project <package>`. Give the roles that
file anyway, saying in `notes` that it was written for another app: a rule
it sets only for that app is not a finding here.

## 5. Run the round

All areas run in one round, with no stop between them. First record what
the round reviews, so a later round can review only what changed since:
`node ${CLAUDE_SKILL_DIR}/scripts/findings-file.mjs reviewed --id <id> --round <n>`
(with `--head <sha>` only when select-reviewers had one: a commit you
review without its working tree. On your own branch, never give `--head`
to `reviewed` or `since`: the working tree is what the next round reviews,
and `--head` would hide what is not committed). Then get the trees to
diff with `findings-file.mjs since --id <id> --round <n>` (the same
`--head`): round 1 gives the whole change, from the merge base, with
staged, uncommitted and untracked files in it; a later round gives what
changed since the round before. For each area, write two files, so the
roles do not each recompute them. Write them with `diff-lines.mjs
--numbered`, not with `git diff` alone: each line then starts with its line
number in the file, which is the number that the roles cite.

- the round's diff, `node ${CLAUDE_SKILL_DIR}/scripts/diff-lines.mjs --numbered <from> <to> -- <area files> > "$TMPDIR/review-r<n>-<area slug>.diff"`,
  for the finders;
- the whole change, `node ${CLAUDE_SKILL_DIR}/scripts/diff-lines.mjs --numbered <whole from> <to> -- <area files> > "$TMPDIR/review-<area slug>-whole.diff"`,
  with the `from` of `since --whole`, for the verifiers, so a line that
  round 1 added is never judged pre-existing in a later round.

In a later round, run `select-reviewers.mjs` again and keep, in each area,
only the files in `since`'s `files`: a file that a fix added joins the area
it belongs to, and an area with none of the files does not run. Never use
`<sha>...HEAD` for a round: it misses what is not committed.

**The agent budget.** The round's agents are `agents.planned`: the finders
and the security reviewers of every area. When `agents.over` is true, ask
one time before you launch the round: give the count and the budget, say
that the vote then adds about 2–3 verifiers for each Important finding,
and offer to run it all or to narrow the scope. Ask in autonomous mode too:
spending more is the user's call.

**The requests.** Create the step folders one at a time (the script numbers
them), with `<run>` the findings file's ID and `<n>` the round:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs <role> --run <run>-r<n> --head "$(git rev-parse HEAD)" --base <base ref> --repo "$(git rev-parse --show-toplevel)" --stdin <<'JSON'
{ "params": { ... }, "quoted": [ ... ] }
JSON
```

- Give each `role-step.mjs` call `--model <model>/<effort>`: the role's
  entry in the area's `roles`, and its entry of `models` for a verifier.
- One `finder` request for each finder in the area's `roles`. `params`:
  `mode: "review"`, `area: { name, files }`, `diff`, `items` (the `body`
  paths of the area's `items` from `select-reviewers`: the checklist items
  that its diff triggers, at every depth), `gate` (the tools file, when
  there is one), `standards` (`${CLAUDE_PLUGIN_ROOT}/principles/core.md`,
  `${CLAUDE_PLUGIN_ROOT}/principles/code.md`, the owning `CLAUDE.md` of each of the area's files (the nearest one above each file, each one once)),
  `intent` (the plan path, or `$TMPDIR/review-<n>-description.md` with the
  pull request's title and body), `prior` (the findings file's path from
  round 2 on), `review-md` (when select-reviewers gives `review-md: true`:
  the path of a file that holds `git show <base ref>:REVIEW.md`, written to
  `$TMPDIR/review-<n>-REVIEW.md`), and
  `notes` (the user's notes; "the tidy skill already ran on every commit"
  when the caller says so, as `/mochi:build` does). Text that another person
  wrote (their pull request body) goes in `quoted`, not in `params`. On a
  colleague's pull request, also
  `guides: ["${CLAUDE_SKILL_DIR}/assets/conventions.md"]`.
- One `security-reviewer` request when the area's `security` is not null,
  with the same `params`, without `guides`, plus `boundary` (the area's
  `boundary` list and its `security` reason).
- One `finder` request for the spec check, when step 1 read a spec, on the
  model of `spec`. `params`: `mode: "spec"`, `area: { "name": "Spec" }`,
  `diff` (the whole change of every file, written as above from
  `since --whole`, to `$TMPDIR/review-spec-whole.diff`), `sources` (each
  spec's short name, for example `#12`), `standards` (as for a finder) and
  `guides: ["${CLAUDE_SKILL_DIR}/assets/spec-check.md"]`. `quoted`: each spec as
  `{ "source": "<its short name>", "file": "<its saved file>" }`, and the pull
  request's title and body. Never give it `prior`: in a later round, give it
  `requirements`, the list that `since` printed. `Spec` is an area of the
  findings file, with its states. In a later round, run it again only when it
  is not `done`, or when `since` lists a file and a `spec.*` finding is open
  or fixed.

**The roles.** Launch every role of every area in **one message**, in
parallel. Each is an `Agent` call with a description that starts with the
role and the area (`finder (opus/medium) — TypeScript server/`):

- A finder or the security reviewer: `subagent_type` `mochi:finder` or
  `mochi:security-reviewer`, the `model` and `effort` that its entry in the
  area's `roles` gives, and the step folder as the whole prompt.

When an agent type is not available, launch a general-purpose agent told to
follow its file in `${CLAUDE_PLUGIN_ROOT}/agents/` (the one whose `name`
matches) with that step folder, and say so.

When they reply, merge every folder:

`node ${CLAUDE_SKILL_DIR}/scripts/findings-file.mjs merge --id <id> --round <n> <step folder>...`

It checks each result first. When one fails, it records nothing and names
each folder that failed: that role counts as `FAILED`, and its findings are
lost. Name it in the report, and merge the other folders.
Its `lines` names each finding whose cited line was past the end of its
file: mapped to the file's line, or kept with no line and a note. Name them
in the report, each with its note. Its `now-met` names the open spec findings
whose requirement the code now meets: record each one with
`findings-file.mjs answer --id <id> <finding id> --verdict fixed --reason "met since round <n>"`.
Its `not-mentioned` names the open and skipped ones whose requirement the
check did not have at all: they stay as they are, and the report says so.
Its `new-places` names each open rule finding that now also has a new place:
name the place in the report.

**The vote.** Run `findings-file.mjs candidates --id <id> --round <n> --agents '${user_config.review_agents}'`.
Add its `agents.voters` (the verifiers that start now) to the agents that
this round already ran. When that is above `agents.budget`, ask before you
launch the verifiers, also in autonomous mode: give this count, the count
with `agents.most` in place of `agents.voters` (all the stages that the vote
can need) and the budget, and offer to vote on all of them or to narrow the
scope. A yes to vote on all of them covers the count with `agents.most`.
Then, for each candidate, create `voters` `verifier` requests (the vote's
first stage: 2 of 3 at standard and deep), the first one on the first model
of `models`, the next on the next, with `params`: `finding` (its ID), `claim` (the candidate's `finding` object, as
it is), `diff` (its area's whole-change file), `standards`
(`${CLAUDE_PLUGIN_ROOT}/principles/core.md` and the owning `CLAUDE.md` of each of the area's files (the nearest one above each file, each one once)),
and `may-run-tests: true`. Never give
a verifier the finder's result, another vote, or your own view. A claim with
a `requirement` also gets `guides: ["${CLAUDE_SKILL_DIR}/assets/spec-check.md"]`
and `spec` (the saved files of step 1), and its `diff` is the spec check's. A
claim of class `convention.rule` gets
`guides: ["${CLAUDE_SKILL_DIR}/assets/conventions.md"]`. Launch
every verifier in one message, as `mochi:verifier`, with the label that
`role-step.mjs` printed, each on its own `model` and `effort`. When they
reply, record every folder:

`node ${CLAUDE_SKILL_DIR}/scripts/findings-file.mjs vote --id <id> --round <n> <step folder>...`

It checks each result first, and `rejected` names each one that is no vote,
with the reason: never count its verdict yourself. Its `next` lists each
finding that the votes so far leave open: a split, a rejected vote, a tag
the next vote could change, or a pre-existing proposal that its one voter
tagged Important (`widened`). For each entry, create `voters` more verifier requests, one on each of its `models`, with the
same `params`, launch them in one message, and run `vote` again. Repeat
while `next` is not empty, at most as many more times as the vote has
voters (`voters.per-important` of `select-reviewers`: 3 at standard and
deep); a finding still open after that awaits its vote and blocks: name
it in the report. The budget holds for each stage: before you launch the
verifiers of `next`, also those of a widened finding, add them to the
round's agents: when the total is above `agents.budget` (or above the count
the user said yes to, when they said yes to more), ask, also in autonomous
mode.

## 6. Report and record

Mark each area of the round with `findings-file.mjs area --id <id> "<name>"
--state done`, but leave `Spec` as `current` when its check did not end `DONE`
or its result failed the check, and say that the specs were not checked. Then
run `findings-file.mjs render --id <id>` and read the
Markdown it writes.
Then show the user, in this order:

1. one line on what the change does well, from the finders' `good`;
2. the `Open:` line, and the `Spec:` line with each requirement: met, missing
   or different (or that specs were not checked);
3. the **Important** findings, the security ones first, each with its ID,
   `path:line`, claim and fix, as the findings file gives them (never add
   a fix of your own, such as an optional test);
4. up to 3 nits, each with its fix as the findings file gives it, then up to 2
   convention nits, each with the rule or the examples that it cites;
5. the **Pre-existing** findings, as proposed issues: bugs the change did
   not bring in, for a later change;
6. one line each for the findings the vote refuted, with the reason the
   findings file gives;
7. the findings that a verifier proved by running the tests: the findings
   file marks each one `(proven by running the tests)`. Say it in that
   finding's own line in step 3 or 4 too, and name the findings whose
   proof proved nothing.

An open Important finding blocks merging. Only the user can close a
security finding as `intentional` or `not-worth-it`. Do not paste the
roles' full output.

End the report, and each later reply that ends a fix round or a later
round, with the line that
`node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs --repo "$(git rev-parse --show-toplevel)" --since <start time> --depth <depth>`
prints, with `--capped <capped>` when select-reviewers gave one. Leave it
out when the arguments say `for a build of`: build's own line covers the
review.

## 7. Fix round

On a colleague's pull request, do not offer this round, and do not start it in
autonomous mode: end the report with the offer of step 8. Run it when the user
asks for the edits, in the request or after the report, and first read
[how it differs there](references/colleague-fix-round.md): it stays on this
branch, and pushes nothing without a yes.

The user picks the findings to fix, offering the Important
findings first. In autonomous mode, pick each open Important finding
without asking, and leave the nits and the pre-existing ones open. The fix
round runs like a build slice: the `builder` agent in fix mode judges and
fixes the picked findings, the tidier tidies its change, and the committer
commits it. Open no source or test file here, and edit none: read only the
step folders' `request.json` and `result.json` and the output of the
scripts and of git status.

1. **A clean tree.** Run `git status --porcelain --untracked-files=all`. A
   path outside `.mochi/` stops the round before anything else, also in
   autonomous mode: the builder starts only on a clean tree. Name the paths
   and ask one time: commit them first with the `commit` skill, with
   `scope: <those paths>` (they are part of the reviewed change), or stop,
   with the findings left open. Never stash or discard them.
2. **The user's skips.** For each finding that the user closes instead of
   fixing, record
   `findings-file.mjs answer --id <id> <finding id> --verdict intentional|not-worth-it --reason "<the user's reason>" --by user`.
   Only you pass `--by user`, and only for the user's own decision.
3. **The owning part.** On a stacked branch (its base is not the default
   branch), call the stacker with `command: "owner"`, `lines`: the
   `<path>:<line>` of each picked finding, and `merged` when the arguments
   say whether the base's pull request is merged. For an inherited flaw,
   give the line of the original, not this part's copy. To call it, run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs stacker --run <id>-r<n>-stack --head "$(git rev-parse HEAD)" --base <base> --repo "$(git rev-parse --show-toplevel)" --stdin`
   with `{ "params": { ... } }` in a quoted heredoc, run the `stacker` skill
   with the step folder that it prints, then
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs <step folder>`,
   and read `result.json`. A failed check, or `FAILED`: show the error and
   stop. `NEEDS-INFO`: ask, then write a new request with the answer. A
   line whose `owner` is `base` belongs to the part below. A finding with no
   file has no owner to look for: fix it on this branch.

   When the arguments say `for a build of <plan path>`, as `/mochi:build`
   does, fix such a finding on this branch with the other fixes, and name in
   the reply the part below whose code had the bug. Otherwise the picked
   findings split in two: those of the part below go to a fix round on the
   base first, then the others on this branch. Ask one time before you
   switch to the base, unless the user already agreed. Run items 4 to 6 on
   the base with "no push", then switch back and call the stacker with
   `command: "restack"` and `merged: false`. On `ESCALATE` (a conflict),
   show its reason and stop. From the restack on, each commit request on
   this branch adds "; no pull" and never "; push": a pull would undo the
   restack. Give `/mochi:pr` as the next step: it asks one time, then
   pushes the base and the restacked branches.
4. **The builder.** Run `findings-file.mjs picked --id <id> --ids <the picked IDs>`.
   For the paths of its findings (for one with no file, the files that the
   change touches), run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/pick-standards.mjs <paths>` and
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/verification-commands.mjs <paths>`,
   and `node ${CLAUDE_PLUGIN_ROOT}/scripts/builder-model.mjs '${user_config.build_model}'`
   for the builder's `spec`, `model` and `effort`. Then create the step:

   ```bash
   node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs builder --run <id>-r<n>-fix --head "$(git rev-parse HEAD)" --base <base ref> --repo "$(git rev-parse --show-toplevel)" --model <spec> --stdin <<'JSON'
   { "inputs": { ... }, "params": { ... } }
   JSON
   ```

   `inputs`: `standards` (the first script's list), and `plan` when the
   arguments say `for a build of <plan path>`. `params`: `mode: "fix"`,
   `findings`: `{ "file": <picked's file>, "ids": [...], "list": <picked's findings> }`,
   `round`: `{ "n", "answers" }` (the answers of earlier rounds, from the
   findings file), `verify` (the second script's commands) and
   `attempts: 3`. Launch the agent with `subagent_type` `mochi:builder`,
   the task description `builder — fix round <n>`, and the step folder as
   its prompt, and the `model` and `effort` that builder-model.mjs printed. When it replies, run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs <step folder>`
   and read `result.json`. A check that fails counts as `FAILED`.

   - `DONE`, `FINDINGS-JUDGED`: say its summary. Go on to item 5 when its
     `changed` is not empty, else to item 6.
   - `ESCALATE` or `NEEDS-INFO`: stop, with the reason or the questions,
     and the step folder's `changes.patch` when it has one. The findings
     stay open.
   - `FAILED`: show the error and stop.
5. **Tidy and commit.** Run the `tidy` skill with "review fixes, round <n>"
   (and the plan path in a build). For its last tidier step, run
   `role-result-check.mjs` and read its `result.json`. Then run
   `git status --porcelain --untracked-files=all`: the scope is each path it
   lists, without `.mochi/`. A path that is in no `changed` (the builder's
   and each tidier step's) stops the round: name it, and ask the user. Then
   run the `commit` skill with "review fixes, round <n>; scope: <paths>;
   why: <the builder's why>; verified: <builder step folder>", and add
   "; push" only when the arguments say `push`. A tidy or a commit that does
   not end `DONE`, or whose result fails `role-result-check`, stops the
   round: the findings stay open, and you show the role's reason and any
   patch it kept. A verdict is recorded only after its commit.
6. **Record.** Run `findings-file.mjs judged --id <id> <builder step folder>`:
   it records the builder's verdict on each picked finding, and refuses a
   `fixed` verdict whose change is not committed. An exit 1 names what is
   wrong: show it and stop. Then run `render`. Show each finding's verdict
   in one line, and each disagreement (the builder says `wrong` on a finding
   that the vote confirmed) next to its finding, with both sides' evidence.
   Name the builder's `follow-ups` as things it saw and did not fix.
7. **The next round.** In autonomous mode, when this round fixed an
   Important finding, run step 5 again now, as round `<n + 1>`, before you
   report: the fix is reviewed like any change. Otherwise offer the next
   round, and run it when the user asks. It reviews what changed since round
   `<n>` (step 5's `since`), with `prior`. The findings file refuses a
   round over the cap of 3: then say which Important findings are still
   open, and stop.

## 8. Comment on the pull request

When the change is a pull request, end the report by offering once to post
the open findings on it as inline comments, or the ones that the user
picks. In autonomous mode too, post nothing without a yes. Get them with
`findings-file.mjs comments --id <id> --pr <n> --head <sha> [--ids <id,id>]`,
with the pull request's last pushed commit
(`gh pr view <n> --json headRefOid --jq .headRefOid`). First run
`git fetch <the base repository's remote> refs/pull/<n>/head`: the author can
have pushed since the review started, also from a fork. When the fetch fails,
go on with a commit that is already here. Open the
code of each nit it includes and confirm it, as nits get no vote, and leave
out one that does not hold. Show the user every comment, and post them only after they
approve, even when they asked for the comments themselves. Post them as one
review, with
`gh api -X POST repos/<owner>/<repo>/pulls/<n>/reviews --input <file>`
(`event: "COMMENT"`, a `body` with the scope reviewed and one line on what
works, and the `comments` array, each with `path`, `line`, `side: "RIGHT"`
and `body`). The script's `body` list has the findings that cannot go inline:
no file, no line, or a line that the pull request's diff does not show. Put
them in the review's `body`, with their `path:line` when they have one, and
never in `comments`: GitHub can refuse the whole review for one. Its
`not-in-head` names the findings on code that the pull request does not have,
such as a local commit: leave them out, and say so. Give the user its URL, and record it with
`findings-file.mjs posted --id <id> <finding id>... --comment <url>`.

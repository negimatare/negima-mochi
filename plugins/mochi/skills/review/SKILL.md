---
name: review
description: Review a change (a PR, a branch, or uncommitted work) as one system — a script decides the depth, the areas and the roles; independent finders on mixed models and a blocking security reviewer look for bugs; verifiers vote on each finding; a script-owned findings file keeps the tags and survives across sessions. Use when the user asks to review a PR or a set of changes.
argument-hint: "[PR number | branch | nothing for the current branch] [scope notes in plain words]"
allowed-tools: Bash(node ${CLAUDE_SKILL_DIR}/scripts/review-target.mjs), Bash(node ${CLAUDE_SKILL_DIR}/scripts/review-target.mjs *), Bash(node ${CLAUDE_SKILL_DIR}/scripts/select-reviewers.mjs *), Bash(node ${CLAUDE_SKILL_DIR}/scripts/findings-file.mjs *), Bash(node ${CLAUDE_SKILL_DIR}/scripts/prove-test.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs *)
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
- **`own: false`**: another person wrote the pull request, so the fix round
  edits no file of the change (step 7).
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

## 2. Decide the depth, the areas and the roles

`<run>` below is the review's ID (step 3), and `<base ref>` the `base` field
of step 1, not the local base branch, which can be behind. Run

```bash
node ${CLAUDE_SKILL_DIR}/scripts/select-reviewers.mjs --base <base ref> --ceiling '${user_config.review_depth}' --models '${user_config.review_models}' --agents '${user_config.review_agents}'
```

with `--depth quick` or `--depth deep` when the user asks for one, and
`--full` when the user asks for a full review. Keep the three settings
flags as they are written here, in single quotes: they are the user's
plugin options, and the script takes the cheap default for a value it
cannot use. It prints JSON: the `depth` and its `reason`, the `areas` (each
with its `name`, `files`, `boundary`, `security`, `items`, `roles` and
`extra`), the `voters`, the `skipped` files, and `agents`, the round's count.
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
same `--id`. The script writes `.reviews/REV-<date>-<id>.json` and its
rendered `.md`; never edit either one by hand. When `ignored` is false, tell
the user once that `.reviews/` is not ignored by git.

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

In the `## Verification` block of each `CLAUDE.md` that owns an area (the
nearest one above its files), take the typecheck and lint lines only: not
tests, builds or services. Run each from that file's folder, one time for
each `CLAUDE.md`, and write the command, its exit code and its output to
`$TMPDIR/review-<area slug>-tools.txt`. A `CLAUDE.md` with no typecheck or
lint line gives no file; say so in one line.

When that `CLAUDE.md` has a `## Dead-code check` block, run its command
from the same folder too, and write the command, its exit code and its
output to `$TMPDIR/review-<area slug>-dead-code.txt`, for the hygiene
checklist (step 5). The reviewers are read-only and never run it. Its
items are not tool findings, whatever its exit code: only the hygiene
checklist judges them, since a framework can wire code the tool cannot
see.

On a pull request that another person wrote (`own: false`), these commands
run their code, as a lint config is code. Ask one time, before running
them, and say that a yes also lets the verifiers run the pull request's
tests to prove a claim. When the user says no, run nothing and say so in
one line.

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
to `reviewed` or `since`: a fix round leaves its fixes uncommitted, and
`--head` would hide them). Then get the trees to
diff with `findings-file.mjs since --id <id> --round <n>` (the same
`--head`): round 1 gives the whole change, from the merge base, with
staged, uncommitted and untracked files in it; a later round gives what
changed since the round before. For each area, write two files, so the
roles do not each recompute them:

- the round's diff, `git diff <from> <to> -- <area files> > "$TMPDIR/review-r<n>-<area slug>.diff"`,
  for the finders;
- the whole change, `git diff <whole from> <to> -- <area files> > "$TMPDIR/review-<area slug>-whole.diff"`,
  with the `from` of `since --whole`, for the verifiers, so a line that
  round 1 added is never judged pre-existing in a later round.

In a later round, run `select-reviewers.mjs` again and keep, in each area,
only the files in `since`'s `files`: a file that a fix added joins the area
it belongs to, and an area with none of the files does not run. Never use
`<sha>...HEAD` for a round: it misses what is not committed.

**The domain reviewers.** Until the domain reviewers become checklist
items, each one that applies runs as one more finder: its own agent, with a
`finder` request. For each area, pick:

- `mochi:049-abject-testament` (test reviewer) and
  `mochi:2401-penitent-tangent` (hygiene reviewer), except at `quick`
  depth: there the area's one finder applies their checklists itself, from
  `${CLAUDE_PLUGIN_ROOT}/agents/test-reviewer.md` and
  `${CLAUDE_PLUGIN_ROOT}/agents/hygiene-reviewer.md` in its `items`.
- `mochi:031-exuberant-witness` (data reviewer) when the area's diff
  touches database access: SQL, ORM queries or models, migrations, or
  schema files.
- Every reviewer agent from an installed stack plugin whose description
  matches the area's stack (for example a React conventions reviewer for
  `.tsx` files) and whose `Runs only when` condition, if its description
  gives one, holds for the area's diff. When unsure whether it holds,
  launch it.
- `mochi:859-static-carillon` (accessibility reviewer) when the area changes
  markup and none of the stack reviewers picked for it reviews
  accessibility.

Say which were picked and which were skipped.

**The agent budget.** The round's agents are `agents.planned` (the finders,
the test and hygiene reviewers, and the security reviewers) plus the data,
stack and accessibility reviewers you picked. When that total is above
`agents.budget` minus `agents.room`, run `select-reviewers.mjs` again with
the same flags plus `--extra '<json>'`: a JSON object from each area's
`name` to the data, stack and accessibility reviewers you picked for it,
for example `{"React — web/": ["mochi-react:<agent>"]}`. Leave out the test
and hygiene reviewers: `agents.planned` counts them already. It merges
small areas on that count, and its `agents.planned` then includes your
picks. Use its areas, and for each one the test and hygiene reviewers
above quick plus the reviewers in its `extra`, not a new pick. When
`agents.over` is true, ask one time before you launch the round: give the
count and the budget, and offer to run it all or to narrow the scope. Ask
in autonomous mode too: spending more is the user's call.

**The requests.** Create the step folders one at a time (the script numbers
them), with `<run>` the findings file's ID and `<n>` the round:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs <role> --run <run>-r<n> --head "$(git rev-parse HEAD)" --base <base ref> --repo "$(git rev-parse --show-toplevel)" --stdin <<'JSON'
{ "params": { ... }, "quoted": [ ... ] }
JSON
```

- Give each `role-step.mjs` call `--model <model>/<effort>`: the role's
  entry in the area's `roles`, the area's first finder for a domain
  reviewer, and its entry of `models` for a verifier.
- One `finder` request for each finder in the area's `roles`, and one more
  for each domain reviewer picked above. `params`: `mode: "review"`,
  `area: { name, files }`, `diff`, `items` (the area's `items` bodies from
  `select-reviewers`, and at `quick` depth the two checklist paths above),
  `gate` (the tools file, when there is one),
  `standards` (`${CLAUDE_PLUGIN_ROOT}/principles/core.md`,
  `${CLAUDE_PLUGIN_ROOT}/principles/code.md`, the owning `CLAUDE.md`),
  `dead-code` (the area's dead-code file of step 4, for a hygiene reviewer
  and for the finder that applies the hygiene checklist at `quick` depth),
  `intent` (the plan path, or `$TMPDIR/review-<n>-description.md` with the
  pull request's title and body), `prior` (the findings file's path from
  round 2 on), `review-md` (when select-reviewers gives `review-md: true`:
  the path of a file that holds `git show <base ref>:REVIEW.md`, written to
  `$TMPDIR/review-<n>-REVIEW.md`), and
  `notes` (the user's notes; "the tidy skill already ran on every commit"
  when the caller says so, as `/mochi:build` does). Text that another person
  wrote (their pull request body) goes in `quoted`, not in `params`.
- One `security-reviewer` request when the area's `security` is not null,
  with the same `params` plus `boundary` (the area's `boundary` list and its
  `security` reason).

**The roles.** Launch every role of every area in **one message**, in
parallel. Each is an `Agent` call with a description that starts with the
role and the area (`finder (opus/medium) — TypeScript server/`):

- A finder or the security reviewer: `subagent_type` `mochi:finder` or
  `mochi:security-reviewer`, the `model` and `effort` that its entry in the
  area's `roles` gives, and the step folder as the whole prompt.
- A domain reviewer: its own `subagent_type`, the model and effort of the
  area's first finder, and this prompt: "Run as the finder role for the
  step folder `<step folder>`: read its `request.json`, apply your
  checklist to its area, and write its `result.json` as the Report section
  of `${CLAUDE_PLUGIN_ROOT}/agents/finder.md` says, with `role: finder`
  and a `class` from `${CLAUDE_SKILL_DIR}/assets/classes.md` (`other`
  when none fits, saying what it is in `claim`). Your own Output section does not
  apply: a `must` becomes `hint: important`, an `imo` or a `nit` becomes
  `hint: nit`, and your `Mutation:` line goes in `evidence`. Reply with that
  file's one line."

When an agent type is not available, launch a general-purpose agent told to
follow its file in `${CLAUDE_PLUGIN_ROOT}/agents/` (the one whose `name`
matches) with that step folder, and say so.

When they reply, run
`node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs <step folder>` on
each; a check that fails counts as `FAILED`, and its findings are lost:
name it in the report. Then merge the folders whose check passed, and only
those (one bad folder makes the whole merge refuse):

`node ${CLAUDE_SKILL_DIR}/scripts/findings-file.mjs merge --id <id> --round <n> <step folder>...`

**The vote.** Run `findings-file.mjs candidates --id <id> --round <n>`. With
`flood: true`, more Important findings came than a vote can check: stop the
vote, show the count, and say the change is too big for one review: ask
how to split it. The findings stay open, awaiting the vote, and they block.
Otherwise, add the candidates' `voters` to the agents that this round
already ran. When that is above `agents.budget`, ask one time before you
launch the verifiers, also in autonomous mode: give the count and the
budget. A finding still `pending` after the vote counts its extra verifier
the same way. Then, for each candidate, create `voters` `verifier` requests, the
first one on the first model of `models`, the next on the next, with
`params`: `finding` (its ID), `claim` (the candidate's `finding` object, as
it is), `diff` (its area's whole-change file), `standards`
(`${CLAUDE_PLUGIN_ROOT}/principles/core.md` and the owning `CLAUDE.md`),
and `may-run-tests`: always `true` on your own change (`own: true`, a
branch or a build), and on another person's pull request only when the
user said yes at the lint question of step 4 (a test command runs their
code too); otherwise leave it out, and no verifier runs a test. Never give
a verifier the finder's result, another vote, or your own view. Launch
every verifier in one message, as `mochi:verifier`,
each on its own `model` and `effort`, and run `role-result-check.mjs` on
each. Record the folders whose check passed, and only those:

`node ${CLAUDE_SKILL_DIR}/scripts/findings-file.mjs vote --id <id> --round <n> <step folder>...`

A finding still `pending` (a vote was lost or unclear) gets one more
verifier, on the last model of `models`, and one more `vote`.

## 6. Report and record

Mark each area of the round with `findings-file.mjs area --id <id> "<name>"
--state done`. Then run `findings-file.mjs render --id <id>` and read the
Markdown it writes.
Then show the user, in this order:

1. one line on what the change does well, from the finders' `good`;
2. the `Open:` line;
3. the **Important** findings, the security ones first, each with its ID,
   `path:line`, claim and fix, as the findings file gives them (never add
   a fix of your own, such as an optional test);
4. up to 3 nits, each with its fix as the findings file gives it;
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

On a pull request that another person wrote, edit no file outside
`.reviews/`. Offer the comments of step 8 instead, with the findings that
the user picks.

Otherwise, fix what the user picks, offering the Important findings first.
In autonomous mode, fix each open Important finding without asking, and
leave the nits and the pre-existing ones open. A fix changes only what its
finding names: no new checks, tests or behaviour for another finding, nor
for something no finding names; say what else you saw instead.

Before fixing a nit, open its code and confirm it: nits get no vote. Record
each answer with
`findings-file.mjs answer --id <id> <finding id> --verdict <verdict> --reason "<why>"`:

- `fixed` when you fixed it;
- `wrong`, with `--evidence <path:line or command>`, when the code shows
  that it does not hold;
- `intentional` or `not-worth-it` when the user skips it; add `--by user`,
  which a security finding needs.

**The owning part.** On a stacked branch (its base is not the default
branch), a cited line belongs to the part below when all three hold. For an
inherited flaw, test the line of the original, not this part's copy.

- `git blame -L <line>,<line> -- <path>` gives a commit that is an ancestor
  of the base: `git merge-base --is-ancestor <sha> <ref>` for `<base ref>`,
  and for the local `<base>` when it exists, which can hold a fix not pushed
  yet. Either one counts. Exit code 1 means "not an ancestor"; any other
  failure is an error to report, not an answer;
- that commit is not an ancestor of `origin/<default>`, so the line is not
  from the default branch;
- the base's pull request is not merged (`gh pr view <base> --json state`;
  without `gh`, ask).

When the arguments say `for a build of <plan path>`, as `/mochi:build` does,
fix such a finding on this branch with the other fixes, and name in the
reply the part below whose code had the bug. Otherwise, fix it on the base
first, before the other fixes:

1. Tracked files have changes (`git status --porcelain --untracked-files=no`):
   fix it on this branch, and say in the reply why it is not on the base.
2. Ask one time before you switch to the base, unless the user already
   agreed. Fix it there, run the verification commands, and run the
   `commit` skill with "review fix; no push".
3. Switch back and restack this branch onto the base: `gh stack rebase
   --no-trunk` when the stack check of
   `${CLAUDE_PLUGIN_ROOT}/skills/pr/SKILL.md` step 6 passes, else
   `git rebase <base>`. On a conflict, stop and show it, as that step does.
4. Push nothing. Answer the finding `fixed` with the reason
   `fixed on <base>`, and give `/mochi:pr` as the next step: it asks one
   time, then pushes the base and the restacked branches.

After the fixes, run the verification commands listed in the project's
`CLAUDE.md`, then `render` again. When the user asks for another round, or
in autonomous mode while Important findings were fixed, run step 5 again as
round `<n + 1>`, on what changed since round `<n>` (step 5's `since`), with
`prior`. The findings file refuses a round over the cap of 3: then
say which Important findings are still open, and stop.

## 8. Comment on the pull request

When the change is a pull request, end the report by offering once to post
the open findings on it as inline comments, or the ones that the user
picks. Get them with
`findings-file.mjs comments --id <id> --pr <n> [--ids <id,id>]`. Confirm
each nit it includes, as the fix round does, and leave out one that does
not hold. Show the user every comment, and post them only after they
approve, even when they asked for the comments themselves. Post them as one
review, with
`gh api -X POST repos/<owner>/<repo>/pulls/<n>/reviews --input <file>`
(`event: "COMMENT"`, a `body` with the scope reviewed and one line on what
works, and the `comments` array, each with `path`, `line`, `side: "RIGHT"`
and `body`). A finding with no line, or with a line that is not an added
or context line of the pull request's diff (a pre-existing finding, a
removed line), goes in the review's `body` with its `path:line`, not in
`comments`: an inline comment on such a line can make GitHub refuse the
whole review. Give the user its URL, and record it with
`findings-file.mjs posted --id <id> <finding id>... --comment <url>`.

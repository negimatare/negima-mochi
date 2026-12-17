---
name: build
description: Take a change from request (or from an approved plan file in .plans/) to a pushed feature branch in one flow — plan (when the change needs one and has none), implement slice by slice (test first, tidy, commit, push), then review area by area and fix — stopping for the user only to approve the plan, to choose whether to review in a fresh session, and to pick which findings to fix. Never pushes the default branch or opens the pull request. Use when the user asks to build, implement, or ship a feature or change end to end.
argument-hint: "[what to build, or a .plans/ file path, plus anything already decided]"
disable-model-invocation: true
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/pick-standards.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/verification-commands.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-size.mjs *)
---

# Build

The user's request: `$ARGUMENTS`

Run the steps in order. The `plan`, `tidy`, and `commit` skills run with the
Skill tool, and the `builder` agent with the Agent tool. The user can skip a
step by saying so in the request.

## 1. Plan — or say why not

When the request names a plan file in `.plans/`, written by an earlier build
or by `/mochi:refactor` and approved by the user, skip planning. A plan path
that does not exist goes back to the user. Before anything else, run
`node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-size.mjs <plan path>`, on this plan
and on a plan that the `plan` skill writes below. Its JSON decides:

- `kind: "index"`: `/mochi:split` made it an index of parts. Send the user to
  its `parts`, built one at a time.
- `split: true`: the plan is too big for one pull request to review well
  (`slices`, `lines`), or its Ships line names an order that one pull
  request cannot keep (`ships`). Say which of its `reasons` applies, suggest
  `/mochi:split <plan path>`, and build it whole only when the user says so.
- `ask: "ships"`: the plan has no Ships line. Ask the user once whether a
  slice must reach production at another time than the others. Write the
  answer into the plan as the first item of `## Risks and open questions`,
  `- Ships: together` or what must reach production first, and run the
  script again.
- `kind: "part"`: the checks below come first. Then go to step 2, as for a
  `kind: "plan"`.

A part that says `Build after part <n>` waits for that part's pull request
to be merged. Its branch ends in that part's file name; check with
`gh pr view <branch> --json state`, which also sees squash merges, and ask
the user when `gh` cannot tell. Not merged: stop and say so.
Merged: the code under this part has changed, so challenge it again: launch
the bar-raiser on it as the `plan` skill's step 4 does
(`${CLAUDE_PLUGIN_ROOT}/skills/plan/SKILL.md`), and wait for the user to
approve it before step 2.

A part that says `Stacked on part <n>` is built on part n's branch, found the
same way. Part n's pull request is merged: build this part as above, from the
default branch. Part n's branch is not pushed: stop and say part n comes first.
Otherwise this part's **base** is part n's branch: `git fetch`, switch to it,
and pull. Then launch the bar-raiser on this part and wait for the user's
approval, as above.

Otherwise, run the `plan` skill when the request asks for a plan or names
one, the change touches more than one place, the design is not obvious, or
the request leaves the need unclear. Skip planning only for a change
confined to one place with an obvious design. Then state, before writing
code, the one or two behaviours that prove it works, and go on: they form a
single slice.

The plan's hand-over is the **first stop**: wait for the user to approve the
plan. End the hand-over by offering a fresh start: approve here, or run
`/clear` and then the command you give in full, which builds it without the
planning in context — `/mochi:build .plans/<date>-<slug>.md`, followed by
anything the request decided for the build, such as a step to skip. When the
hand-over suggests `/mochi:split`, offer `/mochi:split .plans/<date>-<slug>.md`
instead. The same command resumes it in a later session. In autonomous
mode, when the bar-raiser gave no `must`, say so, skip the offer, and go on
to step 2; a `must` still stops. The same holds for the approval of a part,
above.

## 2. Implement slice by slice

The `builder` agent changes the code, one slice at a time, as a role of the
mochi role contract (`${CLAUDE_PLUGIN_ROOT}/contract/role-contract.md`,
section 10): it starts with only what its request names, and it never
commits. In this step, read only the plan, the step folder's `request.json`
and `result.json`, and the output of the scripts below. Open no source or
test file of the slice, and do not check a fact of the plan yourself: a
fact that looks wrong is the builder's to report, as `plan-broken`. Take
the slices in the plan's order. For each one:

1. **Check the tree.** Run `git status --porcelain --untracked-files=all`.
   A path outside `.plans/`, `.reviews/` and `.mochi/` (local changes before
   the first slice, or a file that a commit left out) makes the builder
   stop with `FAILED`. Name the paths and ask the user: commit them first
   with the `commit` skill, or stop.
2. **Request.** For the files that the plan names for the slice (its
   Approach; the repository root when it names none), run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/pick-standards.mjs <files>` and
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/verification-commands.mjs <files>`.
   An empty `verify` (the `CLAUDE.md` has no `bash` block under
   `## Verification`): take the commands that its Verification section names
   in words or a list; when it names none, say so once, and the builder runs
   only the slice's tests. Then run:

   ```bash
   node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs builder --run <plan id> --head "$(git rev-parse HEAD)" --base <base> --repo "$(git rev-parse --show-toplevel)" --stdin <<'JSON'
   { "inputs": { ... }, "params": { ... } }
   JSON
   ```

   - `<plan id>`: the plan's file name without `.md`; without a plan,
     today's date and a slug of the change, as `commit` names its run
     (`20261105-member-discount`). `<base>`: the default branch
     (`node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs`), or a
     stacked part's base.
   - `inputs`: `standards` (the first script's list), `plan` when there is
     one, `view` when `.plans/<date>-<slug>.view.json` exists, and `prior`:
     the `result.json` of each earlier builder step of the run.
   - `params`: `mode: "slice"`; `slice`: `{ "n", "title", "behaviours" }`
     from the plan (in a refactor plan, the behaviours that must not
     change, with their pinning tests); without a plan, slice 1 with the
     behaviours of step 1 and a `why` from the user's request;
     `tests: "write-first"`; `verify`;
     `runtime`, the second script's `runtime`, only on the last slice that
     changes the UI or how the app starts (its entry point, its startup
     config or wiring); `attempts: 3`.
3. **Build.** Launch the agent with `subagent_type` set to `mochi:builder`,
   the task description `builder — slice <n>`, and the step folder as its
   prompt. With mochi alone, give it no model: it runs on the session's.
   When it replies, run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs <step folder>`
   and read `result.json`, not the reply. A check that fails counts as
   `FAILED`.
4. **Act on the status.**
   - `DONE`, `IMPLEMENTED`: say its summary and each of its `drifts` in one
     line. Go on to the tidy.
   - `DONE`, `ALREADY-WORKS`: say that the slice already works, with its
     evidence; no tidy and no commit for this slice. Go on to the next.
   - `ESCALATE` or `NEEDS-INFO`: stop, and give the user the reason or the
     questions, and the step folder's `changes.patch` when it has one: it
     keeps the builder's work. `plan-broken`: what broke and what you
     propose; never build something else quietly. Then, by the user's
     answer: a new request for the same slice, with `answers`, `resume`
     (only when there is a patch) and the escalated `result.json` in
     `prior`; or the user takes the slice over: apply the patch with
     `git apply --binary` when there is one, and when the user says that
     the slice is done, go on to its tidy and commit, without `verified`;
     or the build stops.
   - `FAILED`: show the error and stop.
5. **Tidy.** Run the `tidy` skill with the plan path. If it stops to ask
   about a cross-subsystem refactor, that question goes to the user before
   continuing.
6. **Commit and push.** Run the `commit` skill with "slice <n>: <slice>;
   push; why: <the result's why>; verified: <step folder>". The slice
   becomes one commit on the feature branch. Do not create or switch
   branches yourself: on the default branch, the first commit creates the
   feature branch with the name `commit` gives it. For a stacked part, add
   "; stacked on <base>", so that the first commit creates this part's
   branch from the base and leaves the base alone.

Keep each builder's `drifts`, `follow-ups` and the tests it added for the
hand-over.

## 3. Review and fix

**First, offer a fresh session.** With more than one slice built, the
slices fill the context the review would carry. Unless the request already
says to review here, stop after the last slice. Give step 4's hand-over
first, all but what the review will change, and mark the audit candidates
there, since a fresh session will not come back to it. Then ask in one
question: review here, or run `/clear` and then the command you give in
full — `/mochi:review <branch>`, with `against <base>` for a stacked part,
`for a build of <plan path>`, `the tidy skill ran on every slice` when it
did, and `commit and push each area's fixes`. Give the command after it
too: `/mochi:pr`, or `/mochi:pr <base>` for a stacked part. Wait for the
answer before reviewing. In autonomous mode, review here without asking.

To review here, run `/mochi:review` on the feature branch, with
`for a build of <plan path>`: a fix for code of the part below then stays
on this part. When the `tidy` skill ran on every slice, tell it so; not
when the user skipped it. For a stacked part, review it against its base,
so that the review sees only this part.
Its report for each area is the **second stop**: the user picks which
findings to fix. Fix those, rerun the verification commands, run the
`commit` skill with "review fixes; push", and move to the next area when
the user says so. In autonomous mode, pass `autonomous` to the review: after
each area's fixes of its Critical and High findings, rerun the verification
commands, run the `commit` skill with "review fixes; push", and go on to the
next area without a stop. These pushes go to the feature branch, as each
slice's push does.

## 4. Hand over

When step 3 already gave this hand-over before the review, report only what
the review changed, the findings left open, and the next step. Otherwise
report, briefly:

- what was built, against the plan's Acceptance;
- the feature branch and its commits, all pushed;
- the tests added, and the verification commands with their results;
- the builders' drifts from the plan, and their follow-ups, proposed as
  issues and not done;
- what the tidy steps and the review changed, and the findings left open;
- manual checks the project's `CLAUDE.md` requires (for example a two-client
  smoke test), still to do;
- the next step: `/mochi:pr` opens the pull request; for a stacked part,
  `/mochi:pr <base>`, so that it targets the part below.

When the plan names a refactor audit file in `.reviews/`, mark the candidates
it implemented as done there.

Remind the user that the plan's files in `.plans/` are deleted once the change
is merged.

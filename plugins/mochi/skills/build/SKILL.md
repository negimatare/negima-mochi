---
name: build
description: Take a change from request (or from an approved plan file in .mochi/plans/) to a pushed feature branch in one flow — plan (when the change needs one and has none), implement slice by slice (test first, tidy, commit, push), then review in one round over all areas and fix — stopping for the user only to approve the plan and to pick which findings to fix. Never pushes the default branch or opens the pull request. Use when the user asks to build, implement, or ship a feature or change end to end.
argument-hint: "[what to build, or a .mochi/plans/ file path, plus anything already decided]"
disable-model-invocation: true
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/builder-model.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/skills/review/scripts/findings-file.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/pick-standards.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/verification-commands.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-size.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/persona.mjs *)
---

# Build

The user's request: `$ARGUMENTS`

Run the steps in order. The `plan`, `tidy`, `commit` and `review` skills run
with the Skill tool, and the `builder` agent with the Agent tool. The user can
skip a step by saying so in the request.

## 1. Plan — or say why not

First run `node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs --start` and keep the time it prints: the cost line at the end counts the agents started since then.

When the request names a plan file in `.mochi/plans/`, written by an earlier build
or by `/mochi:refactor` and approved by the user, skip planning. A plan path
under the old `.plans/` folder that no longer exists is read from
`.mochi/plans/` with the same name, and so is a part path that an index
lists: mochi moves the old folder there. Any other plan path that does not
exist goes back to the user. Before anything else, run
`node ${CLAUDE_PLUGIN_ROOT}/scripts/plan-size.mjs <plan path>`, on this plan
and on a plan that the `plan` skill writes below. Its JSON decides:

- `kind: "index"`: `/mochi:split` made it an index of parts. Send the user to
  its `parts`, built one at a time.
- `split: true`: the plan is too big for one pull request to review well
  (`slices`, `lines`), or its Ships line names an order that one pull
  request cannot keep (`ships`). Say which of its `reasons` applies, suggest
  `/mochi:split <plan path>`, and build it whole only when the user says so.
- `ask: "ships"`: the plan has no Ships line, and nothing else splits it.
  Ask the user once whether a slice must reach production at another time
  than the others. Write the answer into the plan as the first item of
  `## Risks and open questions`, `- Ships: together` or what must reach
  production first, and run the script again.
- `kind: "part"`: the checks below come first. Then go to step 2, as for a
  `kind: "plan"`.

A part that says `Build after part <n>` waits for that part's pull request
to be merged. Its branch ends in that part's file name; check with
`gh pr view <branch> --json state`, which also sees squash merges, and ask
the user when `gh` cannot tell. Not merged: stop and say so. When the header
also names an event to wait for, for example `and every mobile client has
upgraded`, ask the user once whether it holds. It does not: stop and say so.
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
plan, then go on to step 2. When the hand-over suggests `/mochi:split`, give
`/mochi:split .mochi/plans/<date>-<slug>.md`. Only when the user stops here, give
the command that resumes the build in a later session:
`/mochi:build .mochi/plans/<date>-<slug>.md`, with anything the request decided for
the build, such as a step to skip. In autonomous mode, when the bar-raiser
gave no `must`, say so and go on to step 2; a `must` still stops. The same
holds for the approval of a part, above.

## 2. Implement slice by slice

The `builder` agent changes the code, one slice at a time, as a role of the
mochi role contract (`${CLAUDE_PLUGIN_ROOT}/contract/role-contract.md`,
section 10): it starts with only what its request names, and it never
commits. The tidier and the committer, which the `tidy` and `commit` skills
call, read the change after it. In this step, read only the plan, the
`request.json` and `result.json` of the step folders, and the output of the
scripts and of git status. Open no source or test file, run no `git diff`,
and do not check a fact of the plan yourself: a fact that looks wrong is the
builder's to report, as `plan-broken`. Take the slices in the plan's order.
For each one:

1. **Check the tree.** Run `git status --porcelain --untracked-files=all`.
   A path outside `.mochi/plans/`, `.mochi/reviews/` and `.mochi/` (local changes before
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
   only the slice's tests. Run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/builder-model.mjs '${user_config.build_model}'`:
   it prints the builder's `spec`, `model` and `effort` from the user's
   `build_model` setting, and `next`, the step above. Then run:

   ```bash
   node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs builder --run <plan id> --head "$(git rev-parse HEAD)" --base <base> --repo "$(git rev-parse --show-toplevel)" --model <spec> --stdin <<'JSON'
   { "inputs": { ... }, "params": { ... } }
   JSON
   ```

   - `<plan id>`: the plan's file name without `.md`; without a plan,
     today's date and a slug of the change, as `commit` names its run
     (`20261105-member-discount`). `<base>`: the default branch
     (`node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs`), or a
     stacked part's base.
   - `inputs`: `standards` (the first script's list), `plan` when there is
     one, `view` when `.mochi/plans/<date>-<slug>.view.json` exists, and `prior`:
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
   prompt, and the `model` and `effort` that builder-model.mjs printed,
   also on a session of another model. When it replies, run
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
     propose; never build something else quietly. On `needs-judgment`,
     when `next` is not null, also offer to retry the slice one step up.
     Then, by the user's answer: a new request for the same slice, with
     `answers`, `resume` (only when there is a patch) and the escalated
     `result.json` in `prior`, on the same model, or one step up for a
     retry, with
     `node ${CLAUDE_PLUGIN_ROOT}/scripts/builder-model.mjs '${user_config.build_model}' --from <the escalated step's spec>`
     for its `--model`, `model` and `effort`; the next slice goes back to
     the setting's model; or the user takes the slice over: apply the patch with
     `git apply --binary` when there is one, and when the user says that
     the slice is done, go on to its tidy and commit, without `verified`;
     or the build stops.
   - `FAILED`: show the error and stop.
5. **Tidy.** Run the `tidy` skill with the plan path. It asks the user about
   each refactor that crosses subsystems; keep the ones that the user
   declines for the hand-over. An approved one adds a second tidier step to
   the slice. Then, for the last tidier step of the slice, run
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs <step folder>`
   and read its `result.json`. A failed check, or a status other than
   `DONE`, stops the build until the user answers: a new tidy, no tidy for
   this slice, or stop. With no tidy, go on to the commit.
6. **Commit and push.** Run `git status --porcelain --untracked-files=all`.
   The scope is each path that it lists (both paths of a rename), without
   `.mochi/plans/`, `.mochi/reviews/` and `.mochi/`. A path that is in no `changed` of
   the slice (the builder's and that of each tidier step) stops the build:
   name it, and ask the user. A slice that the user took over has no such
   check. Then run the
   `commit` skill with "slice <n>: <slice>; scope: <paths>; push; why: <the
   result's why>; verified: <step folder>". The slice becomes one commit on
   the feature branch. Do not create or switch branches yourself: on the
   default branch, the first commit creates the feature branch with the name
   `commit` gives it. For a stacked part, add "; stacked on <base>", so that
   the first commit creates this part's branch from the base and leaves the
   base alone.

Keep each builder's `drifts`, `follow-ups` and the tests it added for the
hand-over.

## 3. Review and fix

After the last slice, go on in this session: run `/mochi:review` with
`<branch> for a build of <plan path>; the tidy skill ran on every slice; push`.
Leave out the tidy phrase when the user skipped a tidy, or chose no tidy
for a slice. When the user's request asks for a deep review, add `; deep`:
otherwise the review stays within the user's `review_depth` setting, and
says in one line when a sensitive path would have made it deeper. For a stacked part, add `against <base>` after the branch, so
that the review sees only this part; with `for a build of`, a fix for code
of the part below stays on this part. The review runs one round over all
areas. Its report is the **second stop**: the user picks which findings to
fix, and the review fixes them in its fix round, as a slice is built: the
builder in fix mode, the tidier and the committer, which verifies, commits
and pushes each round. Run no verification or commit of your own after
it. In autonomous mode, pass `autonomous` to the review: it fixes the
Important findings without a stop. These pushes go to the feature branch,
as each slice's push does.

## 4. Hand over

Report, briefly:

- what was built, against the plan's Acceptance;
- the feature branch and its commits, all pushed;
- the tests added, and the verification commands with their results;
- the builders' drifts from the plan, and their follow-ups, proposed as
  issues and not done, with the slices whose tidy had crossing refactors
  that the user declined;
- what the tidy steps and the review changed, and the findings left open;
- manual checks the project's `CLAUDE.md` requires (for example a two-client
  smoke test), still to do;
- the next step: `/mochi:pr` opens the pull request; for a stacked part,
  `/mochi:pr <base>`, so that it targets the part below.

When the plan names a refactor audit file in `.mochi/reviews/`, mark each
candidate it implemented as done with
`node ${CLAUDE_PLUGIN_ROOT}/skills/review/scripts/findings-file.mjs mark --kind audit --id <area-slug> <R-n> --state done`,
where `<area-slug>` is the part of the file name after its date, then run
its `render`.

Remind the user that the plan's files in `.mochi/plans/` are deleted once the change
is merged.

End the hand-over with the line that
`node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs --repo "$(git rev-parse --show-toplevel)" --since <start time> --depth <depth>`
prints, with the review's depth, `--capped <capped>` when its
select-reviewers gave one, and `--also bar-raiser=opus` when the `plan`
skill ran in this build.

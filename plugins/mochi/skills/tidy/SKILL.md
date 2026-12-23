---
name: tidy
description: Tidy the concepts the current uncommitted change touches through the tidier role, on Sonnet in a forked context — collapse duplication, fix naming, remove comments that restate the code, give each rule one home, remove dead code, consolidate tests, split oversized files — without changing behaviour, then rerun only the tests the edits could break. Asks the user before a refactor that crosses subsystems. Use after implementing a change and before reviewing or committing it. To restructure existing code that no change touches, use /mochi:refactor.
argument-hint: "[optional: plan path or notes on what the change is for]"
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/pick-standards.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs *)
user-invocable: false
---

# Tidy the current change

The user's notes: `$ARGUMENTS`

This skill coordinates. The `tidier` skill does the tidy itself, as a role
of the mochi role contract
(`${CLAUDE_PLUGIN_ROOT}/contract/role-contract.md`, section 12): it runs in
a forked context on Sonnet, so it knows only what its request says. Read
no source or test file here, and run no `git diff`: the tidier reads the
change. Do not commit, and do not start new work.

## 1. Scope

Run `git status --porcelain --untracked-files=all`. The scope is each path
that it lists (both paths of a rename), without `.mochi/plans/`, `.mochi/reviews/` and
`.mochi/`. With no path left, report "nothing to tidy" and stop; to
restructure existing code, point the user to `/mochi:refactor <area>`.

## 2. Write the request

Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/pick-standards.mjs <each path of the scope>`.
Then run:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs tidier --run <id> --head "$(git rev-parse HEAD)" --base <base> --repo "$(git rev-parse --show-toplevel)" --stdin <<'JSON'
{ "inputs": { ... }, "params": { ... } }
JSON
```

- `<id>`: the plan's file name without `.md` (`20261105-member-discount`),
  else today's date and the branch name (`20261105-feat-member-discount`),
  as `commit` names its run.
- `<base>`: the default branch, from
  `node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs`. When it exits 1,
  the current branch.
- `inputs`: `standards` (the script's list), and `plan` when the notes give
  a plan path.
- `params`:
  - `scope`: the paths of step 1.
  - `notes`: the rest of the notes, when there are any.
  - `protected`: the test paths that the caller says must not change.

It prints the step folder. A non-zero exit names what the request lacks: fix
it and run again.

## 3. Call the tidier

Run the `tidier` skill with the step folder as its argument. When it
replies, run
`node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs <step folder>`, and
then read `result.json`, not the reply. A check that fails counts as
`FAILED`.

## 4. Act on the status

- `DONE`: say the summary in one line: for `TIDIED`, with the paths of
  `changed`; for `ALREADY-CLEAN`, that the change is already clean. The
  details are in `result.md` of the step folder. Then show each item of
  `crossing`, with its concept, files, why and risk, and ask the user
  whether to make it. For the items that the user approves, write a new
  request as steps 1 and 2 say, with those items in `answers` and this
  `result.json` in `inputs.prior`, and act on its result in the same way.
  Never ask about an item two times. For an item that the user declines,
  say that it stays as it is: the caller keeps it as a follow-up.
- `ESCALATE` or `NEEDS-INFO`: show the reason or the questions, and the
  step folder's `changes.patch` when it has one. It is against `head`, so
  it holds the change and the tidier's edits together; the tree holds the
  change as it was before the tidy. The user
  decides: a new request with the answers in `answers`, or no tidy.
- `FAILED`, or a failed check: show the error and stop.

## 5. Report

- The summary, and the paths that the tidier changed.
- The crossing refactors that the user declined.
- The step folder, for the details in `result.md`.

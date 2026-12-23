---
name: commit
description: Commit the current work — split unrelated changes into separate commits, choose the paths and the reason for each, and hand each one to the committer role, which stages by explicit path, verifies, and writes a checked semantic message. Pushes only when the caller asks, and then to a feature branch, never to the default branch. Use when the user asks to commit, and from the mochi workflows that commit their slices.
argument-hint: "[optional: what to include, how to split, or \"push\"]"
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs *)
user-invocable: false
---

# Commit

The user's notes: `$ARGUMENTS`

This skill coordinates. The `committer` skill does the commit itself, as a
role of the mochi role contract
(`${CLAUDE_PLUGIN_ROOT}/contract/role-contract.md`): it runs in a forked
context on Haiku, so it knows only what its request says.

Commit the changes as they are: change no file here. The committer runs the
verification and the push checks; a check that fails comes back to you as a
status, and the user decides what to fix.

## 1. Look

When the caller names the scope (`scope: <paths>`), run
`git status --porcelain -- <scope>` only, with no `git diff` and no
`git log`: one slice is one group, and the committer writes the message.
Otherwise run `git status`, `git diff`, `git diff --cached`, and
`git log --oneline -10` (the repo's message style and scopes are a model to
follow where they are sound). Nothing to commit: say so and stop.

## 2. Group

One concern per commit: a change that can be accepted or reverted without the
other is a separate group. A workflow that commits one slice gets one group,
without a proposal. When the work mixes concerns, propose the groups, unless
the user left the split to you: then take them and say so in one line.

Leave working state out of every group: `.mochi/plans/`, `.mochi/reviews/`, `.mochi/`,
scratch files, anything the user did not ask to include. Commit the groups
that change code before the docs-only ones, so that the verification runs
before the first commit.

When the caller asks to push, choose the branch now. List the branches that
nothing pushes to with
`node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs --protected`: the
default branch first, then the branch of `origin/HEAD`. Never assume
`master` or `main`. When the current branch is one of them, or the caller
says that the work is stacked on the current branch, the first group gets a
new feature branch, `<type>/<slug>`: `<type>` from the first commit,
`<slug>` from the plan file name without its date, else from the subject. A
`feat` commit for `.mochi/plans/20261105-member-discount.md` goes on
`feat/member-discount`. On any other branch, stay.

## 3. Write a request for each group

One group at a time, in order: each request names the head that the commit
before it left. Run:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs committer --run <id> --head "$(git rev-parse HEAD)" --base <base> --repo "$(git rev-parse --show-toplevel)" --stdin <<'JSON'
{ "params": { ... } }
JSON
```

- `<id>`: the plan's file name without `.md` (`20261105-member-discount`),
  else today's date and the branch name (`20261105-feat-member-discount`).
  The same `<id>` for each group of this commit.
- `<base>`: the default branch, from
  `node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs`. When it exits 1,
  the current branch.
- `params`:
  - `scope`: the group's paths.
  - `why`: the reason for the change. Take it from the caller (the plan or
    its slice, the bug report, the finding), else from the user's request
    and the diff. Say it in your reply. Ask the user only when nothing gives
    a reason.
  - `slice`: `{ "n", "title" }` when a workflow commits a slice.
  - `ticket`: the tracker ID, from the branch, the commits or the user.
  - `branch`: the feature branch of step 2, in the first group's request
    only.
  - `trailers`: each trailer that the session's instructions require, for
    example a `Co-Authored-By` line, as one string each.
  - `guideline`: the path of the project's commit guideline, when its
    `CLAUDE.md` names one.
  - `push`: `true` only when the caller asks to push.
  - `pull`: `false` when the caller says "no pull": a branch that was just
    restacked has diverged from its upstream, and a pull would replay it
    onto the old one.
  - `pr-open`: `true` when the caller or the user says that the branch has
    an open pull request.
  - `verified`: the builder step folder, when the caller names one
    (`verified: <step folder>`). The committer skips the checks that it
    passed on the same tree (role contract, section 10).

It prints the step folder. A non-zero exit names what the request lacks: fix
it and run again.

## 4. Call the committer

Run the `committer` skill with the step folder as its argument. When it
replies, run
`node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs <step folder>`, and
then read `result.json`, not the reply. A check that fails counts as
`FAILED`.

## 5. Act on the status

- `DONE`: say the summary in one line, with any note in it (for example
  that `gh` could not tell whether a pull request is open), and go to the
  next group. After the last one, confirm with
  `git log --oneline -n <commits made>`.
- `ESCALATE`, `needs-judgment`: the message check failed three times. The
  scope is still staged, and the last draft is `message.txt` in the step
  folder. Show the check's lines and the draft, and wait: the later groups
  wait too. When the user agrees, or gives a new message (write it to that
  file from Bash, with a quoted heredoc), run
  `git commit --cleanup=strip -F <step folder>/message.txt`, then push it
  as the committer does when the caller asked to push. When the user
  declines, unstage the scope with `git restore --staged -- <scope>`.
- `ESCALATE`, another kind: show the reason. For `needs-human`, the user
  decides, for example on a rebase conflict or a failed push check; push
  only when the user says so. Do not commit the later groups.
- `NEEDS-INFO`: ask the user its questions, then write a new request.
- `FAILED`, or a failed check: show the error and stop.

Without a request to push, end by saying that the commits are ready to push.

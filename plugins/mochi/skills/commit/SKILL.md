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

## 1. Look

Run `git status`, `git diff`, `git diff --cached`, and `git log --oneline -10`
(the repo's message style and scopes are a model to follow where they are
sound). Nothing to commit: say so and stop.

## 2. Group

One concern per commit: a change that can be accepted or reverted without the
other is a separate group. A workflow that commits one slice gets one group,
without a proposal. When the work mixes concerns, propose the groups, unless
the user left the split to you: then take them and say so in one line.

Leave working state out of every group: `.plans/`, `.reviews/`, `.mochi/`,
scratch files, anything the user did not ask to include.

## 3. Write a request for each group

One group at a time, in order: each request names the head that the commit
before it left. Run:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs committer --run <id> --head "$(git rev-parse HEAD)" --base <base> --stdin <<'JSON'
{ "params": { ... } }
JSON
```

- `<id>`: the plan's file name without `.md` (`20261105-member-discount`),
  else today's date and the branch name (`20261105-feat-member-discount`).
  The same `<id>` for each group of this commit.
- `<base>`: the default branch, from
  `node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs`.
- `params`:
  - `scope`: the group's paths.
  - `why`: the reason for the change. Take it from the caller (the plan or
    its slice, the bug report, the finding), else from the user's request
    and the diff. Say it in your reply. Ask the user only when nothing gives
    a reason.
  - `slice`: `{ "n", "title" }` when a workflow commits a slice.
  - `ticket`: the tracker ID, from the branch, the commits or the user.
  - `branch`: `{ "slug" }`, the plan's file name without its date, and
    `"stacked-on": "<branch>"` when the caller says that the work is stacked
    on that branch.
  - `trailers`: each trailer that the session's instructions require, for
    example a `Co-Authored-By` line, as one string each.
  - `guideline`: the path of the project's commit guideline, when its
    `CLAUDE.md` names one.
  - `push`: `true` only when the caller asks to push.
  - `pull`: `true` when the branch tracks a remote.

It prints the step folder. A non-zero exit names what the request lacks: fix
it and run again.

## 4. Call the committer

Run the `committer` skill with the step folder as its argument. When it
replies, run
`node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs <step folder>`, and
then read `result.json`, not the reply. A check that fails counts as
`FAILED`.

## 5. Act on the status

- `DONE`: say the summary in one line, and go to the next group. After the
  last one, confirm with `git log --oneline -n <commits made>`.
- `ESCALATE`, `needs-judgment`: the message check failed three times. The
  scope is still staged, and the last draft is `message.txt` in the step
  folder. Show the check's lines and the draft. When the user agrees, or
  gives a new message (write it to that file from Bash, with a quoted
  heredoc), run `git commit --cleanup=strip -F <step folder>/message.txt`.
- `ESCALATE`, another kind: show the reason. For `needs-human`, the user
  decides, for example on a rebase conflict or a failed push check; push
  only when the user says so. Do not commit the later groups.
- `NEEDS-INFO`: ask the user its questions, then write a new request.
- `FAILED`, or a failed check: show the error and stop.

Without a request to push, end by saying that the commits are ready to push.

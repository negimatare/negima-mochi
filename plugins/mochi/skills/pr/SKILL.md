---
name: pr
description: Open a pull request for the current branch — a title and a body that the PR writer role writes on Haiku from the final diff for a busy reviewer, and checks with a script (a TL;DR and a Why that names each drift from the plan, and before and after screenshots for a UI change), plus one-line candidate self-review comments that the user picks from. Shows the draft before posting and creates the PR as a draft. Also restacks a pull request stacked on another one after its base moves or merges, through gh stack when it is set up.
argument-hint: "[optional: base branch, tracker ID, links]"
allowed-tools: Bash(node ${CLAUDE_SKILL_DIR}/scripts/stack-check.mjs *), Bash(node ${CLAUDE_SKILL_DIR}/scripts/pushed.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs *)
disable-model-invocation: true
---

# Pull request

The user's notes: `$ARGUMENTS`

## 1. Check

First run `node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs --start` and keep the time it prints: the cost line at the end counts the agents started since then.

- Tracked files are clean (`git status --porcelain --untracked-files=no`).
  Otherwise run the `commit` skill first.
- The branch is pushed and up to date with its upstream. If not, ask before
  pushing — publishing is the user's call. A stacked branch that has
  diverged from its upstream is restacked instead (below). Run the
  **push checks** before each push that this skill makes, because each push
  feeds a pull request that exists or that this skill opens: the project's
  verification commands from its `CLAUDE.md`, and its "Before a push to an
  open PR" list. A failure stops the push: name the command that failed,
  and push only when the user says so. When the `CLAUDE.md` has no such
  list, say so one time and suggest `/mochi:setup-project`.
- The base is the argument, else the default branch
  (`node ${CLAUDE_PLUGIN_ROOT}/scripts/default-branch.mjs`; when it
  finds none, `gh repo view --json defaultBranchRef --jq .defaultBranchRef.name`),
  and it
  differs from the current branch. A base other than the default branch is
  the branch of the part below: this pull request is **stacked** on it.
- No PR exists yet (`gh pr view`). If one does, its base is the PR's
  `baseRefName`, and the steps below offer to regenerate its body and its
  posted self-review comments.
- A stacked branch is restacked (step 6), before the steps below, when the
  **stack check** finds a reason. After a `git fetch`, run
  `node ${CLAUDE_SKILL_DIR}/scripts/stack-check.mjs <base>` on this branch.
  It prints one JSON object:
  - `restack` lists the reasons: `base-merged`, `base-gone`, `base-moved`,
    `base-ahead` or `diverged`. Restack when the list is not empty.
  - `merged: null` means that gh cannot tell, and `ghError` says why. Give
    that reason and ask the user whether the base is merged, unless the
    arguments say so; `base-gone` makes a merge likely. A yes counts as
    `base-merged`: restack. Step 6 takes the base's last commit from
    `headRefOid`.
  - `base-gone` with `merged: false` means that the base's branch is gone
    but its PR is not merged (closed, or never pushed): stop and ask the
    user what the base is now.
  - When `lost` is not empty, another person pushed to this branch, and the
    restack push would delete those commits: stop, show them, and restack
    nothing.

  When the script exits with an error, show its message and stop.
- When `gh` is missing or not logged in, say so once and go on: take the
  base from the argument or the default branch, and
  write the draft. Only posting needs `gh`.

The writer fills the template of `params.template` (step 3): a template
that the project names wins over the kit's.

## 2. Gather

Read `git log --oneline <base>..HEAD` and `git diff --stat <base>...HEAD`:
the writer reads the full diff, so you need only the commits and the files.
Take the tracker ID from the branch, the commits, or the arguments; ask only
when the work plausibly has one you cannot find. Collect links to the
request (issue, thread) and confirm them.

Then find what the branch already decided, when the files exist:

- **The plan**: `.mochi/plans/<date>-<slug>.md` with any date, where `<slug>` is the
  branch name after its `<type>/`, as the committer names it.
- **The review findings**: `/mochi:review`'s file for this branch,
  `.mochi/reviews/REV-<YYYYMMDD>-<id>.md`, where `<id>` is the pull request number
  or, before there is one, the same `<slug>`. A finding not marked done is
  still open.

## 3. Call the PR writer

The `pr-writer` skill writes the title, the body and the candidate
comments, as a role of the mochi role contract
(`${CLAUDE_PLUGIN_ROOT}/contract/role-contract.md`): it runs in a forked
context on Haiku, so it knows only what its request says.

Call the writer before you tell the user anything else, also when an
Important finding of the review file is still open: the user
decides on the fix with the draft in front of them, in one reply (step 5).
Do not stop to ask about the finding first. The first request leaves it
out.

Run:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs pr-writer --run <id> --head "$(git rev-parse HEAD)" --base <base> --repo "$(git rev-parse --show-toplevel)" --stdin <<'JSON'
{ "inputs": { ... }, "params": { ... } }
JSON
```

- `<id>`: the plan's file name without `.md`, else today's date and the
  branch name (`20261105-feat-member-discount`).
- `inputs`: `plan`, the path of step 2's plan, when it exists. The writer
  never gets the review file: you deal with its open findings.
- `params`:
  - `template`: the template that the project's `CLAUDE.md` names, else
    the repo's `.github/pull_request_template.md`, else
    `${CLAUDE_SKILL_DIR}/assets/pr-body.md`.
  - `ticket` and `links`: from step 2.
  - `images`: `{ "before", "after" }`, the absolute paths of the
    screenshots that the user gives or step 5 makes. When the user already
    gave them, or asked for them, make them (step 5) before the first
    request. In a regenerated body, the image URLs from
    `gh pr view --json body`.
  - `answers`: the user's reasons for drifts, each as `{ "drift", "reason" }`.
  - `known-gaps`: each open finding that the user decided not to fix, one
    line each.

It prints the step folder. A non-zero exit names what the request lacks:
fix it and run again. Run the `pr-writer` skill with the step folder as its
argument. When it replies, run
`node ${CLAUDE_PLUGIN_ROOT}/scripts/role-result-check.mjs <step folder>`, and
then read `result.json`, not the reply. A check that fails counts as
`FAILED`.

- `DONE`: `outputs.title` and `outputs.body` are the paths of `title.txt`
  and `body.md`: show these files and post these files, never a copy.
  `outputs.candidates` and `outputs.drifts` go to step 4 and step 5.
- `ESCALATE`, `needs-judgment`: the check of the title or the body failed
  three times. `title.txt` and `body.md` are in the step folder. Show the
  check's lines and the draft. Post these files only after the user agrees
  or edits them (write the edit to the file from Bash, with a quoted
  heredoc).
- `ESCALATE` of another kind, or `NEEDS-INFO`: show the reason or ask the
  questions, then write a new request.
- `FAILED`, or a failed check: show the error and stop.

Each new input (images, answers, a known gap) and each later change of the
branch is a new request: the writer writes the whole body again, never one
patched sentence.

## 4. Offer candidate comments

The author fixes the review findings before the pull request, so most pull
requests need no self-review comment. Do not write the comments out. List
each candidate of `outputs.candidates` in one line, with its path and line;
leave out one that only repeats an open review finding: a reviewer can do
nothing with "this PR or a follow-up?".
With no candidate, say so in one line.

When the user picks a candidate, write it out at its line, by
`${CLAUDE_PLUGIN_ROOT}/principles/writing.md`, and show it before you post
it:

- The first sentence is the ask: "Design decision for your opinion: …" or
  "Exception to the description: …".
- Concrete before/after against the base (a line new in this PR has no
  before), and the worst case in one sentence.
- Only diff-lifetime questions. Anything every future reader of the file
  needs belongs in the code (a name, a constant), or else in a source comment.

## 5. Show, then post

When an Important finding is still open, name it first, in the
same reply as the draft, and offer to fix it before the pull request goes
out. Until the user declines
the fix, the body does not mention it. When they decline, write a new
request with it in `known-gaps`, and show the new body before you post.

When the diff changes the UI (templates, components, widgets, HTML, CSS)
and the user gave no images, offer in the reply to add a before and an
after screenshot. When the project's `CLAUDE.md` has a `## Runtime check`
command, offer to make them with it, and after a yes:

1. Start clean: `rm -rf "$TMPDIR/pr-<slug>"`. Run the command on this
   branch with `OUT="$TMPDIR/pr-<slug>/after"`.
2. Run it on a copy of the base where this branch forked, so that the
   checkout and `.git` stay as they are: after a `git fetch`,
   `mkdir -p "$TMPDIR/pr-<slug>/base"` and
   `git archive "$(git merge-base origin/<base> HEAD)" | tar -x -C "$TMPDIR/pr-<slug>/base"`.
   From there, run the base's own `## Runtime check` command with
   `OUT="$TMPDIR/pr-<slug>/before"`; when the base has none, give only
   the After image and say why. The copy has no installed dependencies
   and no ignored files: when its lockfile is the same as this branch's,
   link the checkout's installed folder (`node_modules`, `.venv`) into it;
   otherwise ask before installing anything, and with a no, give only the
   After image. Remove the copy after, also when the command fails. Never
   switch the checkout to the base for it.
3. Write a new request with the screen that the diff changes, from each
   folder, in `images`, and show the new body.

With that offer, and whenever the body has screenshots, tell the user to
check that the images show no customer data.

Show the title, the body word for word with its image references, and the
candidate comments in the reply: print `title.txt` and `body.md` with `cat`,
and copy the output into the reply as it is, never a summary or a shortened
path. Ask which candidates to post, and ask the
reason for each item of `outputs.drifts` whose `reason` is `null`; with
the answers, write a new request. Post only after the user agrees. Without
a working `gh`, give the path of `body.md` and the commands below, and stop
there:

```bash
gh pr create --draft --base <base> --title "$(cat <step folder>/title.txt)" --body-file <step folder>/body.md \
  --attach '<before path>#Before' --attach '<after path>#After'
gh api --method POST repos/{owner}/{repo}/pulls/<number>/reviews --input <review.json>
```

with `review.json` as
`{"event": "COMMENT", "comments": [{"path": "...", "line": N, "side": "RIGHT", "body": "..."}]}`.
Run the `gh api` command only when the user picked comments. Give the
`--attach` flags only with screenshots, each with the same absolute path as
its reference in the body. `gh` uploads each file and puts its URL in the
body. When an upload fails, `gh pr create` exits non-zero but still creates
the pull request and prints its URL: take the URL from the output, and
attach the missing image with `gh pr edit <number> --attach`.
Report the URL, and run `gh pr ready <number>` when the user says it is ready.
End that reply, or the reply where this skill stops, with the line that
`node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs --repo "$(git rev-parse --show-toplevel)" --since <start time>`
prints.
At squash merge, the final commit message is the PR title, and the extended
description is the body's Why plus any commit footer (`BREAKING CHANGE:`,
`Refs:`), per the committer's message rules. It never gets the `🍁` line.

After a stacked pull request is created, and before any part of the stack
merges, put the branch in a local stack when `gh stack --version` and
`gh auth status` pass:

First switch to the base, run `gh stack view --short`, and switch back:
`gh stack view` takes no branch and shows the stack of the current branch.

- The base is in no local stack: `gh stack init <branches>`, with every
  branch of the stack from the bottom to this one. Follow each PR's
  `baseRefName` down to the default branch to find them.
- The base is the top branch of a local stack: switch to it, run
  `gh stack add <branch>`, and switch back.
- The base is in a local stack, but not at its top: another branch is
  already stacked on the base, and `add` would put this branch on that
  branch. Do not add it: use the git steps of step 6 for this branch.
- Then run `gh stack link <PR URLs>`, with the URL of every PR of the stack,
  from the bottom to the top. Give URLs, never branch names: `link` pushes
  the branches that it gets as names.

When `init` or `add` fails, report the error, and use the git steps of
step 6 for this stack. When only `link` fails, report it: the local stack
still restacks, and each PR shows its base branch.

## 6. Restack

A stacked pull request goes stale when its base moves. Restack it when the
user asks, or when step 1 finds a reason. Without `gh`, ask the user whether
the base is merged.

**The stack check** passes when `gh stack --version` and `gh auth status`
pass, and `gh stack view` shows this branch in a local stack. The `review`
skill reads this check too. When `gh stack --version` fails, say one time
that `gh extension install github/gh-stack` adds it. When the check passes,
restack the whole stack with `gh stack`:

1. `gh stack rebase`. It rebases each branch onto the one below it, and onto
   the default branch after a base merges. When it refuses to start because
   of untracked files, name them, and ask in one question whether to stash
   them (`git stash push --include-untracked`, and `git stash pop` after the
   restack) or to use the git steps.
2. On a conflict, first show it: the conflicting files
   (`git diff --name-only --diff-filter=U`) and their hunks. Then run
   `gh stack rebase --abort`, which restores every branch. Do not resolve
   the conflict by picking a side.
3. For each rebased branch, switch to it and run the push checks. Then switch
   back.
4. Ask one time before you push, and name each branch that the push replaces
   on the remote. Only after the user agrees, run `gh stack push`. Then run
   `node ${CLAUDE_SKILL_DIR}/scripts/pushed.mjs <branch>...` with each
   branch of the stack: `gh stack push` can report success and push
   nothing. When it names a branch that did not move, name each such branch
   and stop. Do not push it in a different way. When it fails, show its
   message and stop.

When the check fails, restack this branch with git:

1. `git fetch`. Base merged:
   `git rebase --onto origin/<default> <base's last commit>`, with the
   `headRefOid` of the stack check. When it is null, use
   `git merge-base HEAD origin/<base>`, or `git merge-base HEAD <base>` when
   `origin/<base>` is gone; when neither ref exists, stop and ask the user
   for the base's last commit. A squash merge puts the base's commits on the default branch under
   new hashes; this replays only this branch's own commits. Base moved:
   `git rebase <base>` when the local base is ahead of `origin/<base>` (a
   review fix that is not pushed yet), else `git rebase origin/<base>`.
2. On a conflict, stop and show it; do not resolve it by picking a side.
3. Run the push checks on this branch. When the local base is ahead, switch
   to it, run them there too, and switch back.
4. Ask one time before pushing: the push replaces the branch on the remote.
   When the local base is ahead, the same question names its push too. Only
   after the user agrees, push the base with `git push origin <base>` (a
   fast-forward, never forced), then this branch with
   `git push --force-with-lease --force-if-includes -u origin <branch>`:
   git then also refuses a push that would delete a commit that this branch
   never had.

After either path:

- Base merged: `gh pr edit --base <default>` (GitHub may have done it
  already). Then write a new request to the writer (step 3) and regenerate the posted self-review comments
  from the new diff, and show them as step 5 does.
- After the git steps, name the pull requests stacked on this one
  (`gh pr list --base <branch>`): each needs `/mochi:pr` on its branch to
  restack it in turn.

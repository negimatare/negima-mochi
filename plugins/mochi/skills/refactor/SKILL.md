---
name: refactor
description: Restructure existing code in an area (a package, a folder, or a feature) against the project's rules — audit it with the review's finders, checklist items and votes, let the user pick what is worth fixing, and plan behaviour-preserving refactors that /mochi:build implements. Use when the user asks to refactor, restructure, clean up, or pay down debt in existing code, not only the current change.
argument-hint: "[area: folder, package, or feature] [goal or constraints in plain words]"
disable-model-invocation: true
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/skills/review/scripts/findings-file.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/skills/review/scripts/select-reviewers.mjs *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs *)
---

# Refactor an area

The user's arguments: `$ARGUMENTS`

Find what in an area costs the most today, let the user choose, and turn each
choice into a plan that keeps behaviour unchanged. This skill writes no
production code: `/mochi:build` implements each plan.

## 1. Scope

First run `node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs --start` and keep the time it prints: the cost line at the end counts the agents started since then.

- **Area**: the folder, package, or feature in the arguments. With none, or
  one too vague to resolve to folders, ask. List its files with
  `git ls-files <paths>`, without generated files, lockfiles, and vendored
  code. Over about 50 source files, propose sub-areas and ask which comes
  first, with one option to audit them all, one after another. With all,
  stop for the pick only once, after the last sub-area, with every
  sub-area's candidates in one ranked list.
- **The bar**: the area's `CLAUDE.md` and the ones above it, the stack
  plugins' skills, and the mochi principles. Existing code is not the bar.
- **Clean start**: uncommitted changes in the area go back to the user, to
  commit or stash first. The audit must see the code as it is, and each
  refactor must be revertible on its own.

## 2. Resume before auditing

The audit file is `.mochi/reviews/REF-<YYYYMMDD>-<area-slug>.json` under the
repository root (`git rev-parse --show-toplevel`), with the Markdown that
`render` writes next to it, for example `REF-20261105-api-billing.md` for
`api/billing`. The slug is the area's paths, lowercase, with `/` and spaces
as `-`. `findings-file.mjs` owns both files: never write them by hand. Every
command below takes `--kind audit --id <area-slug>`. Start with:

`node ${CLAUDE_PLUGIN_ROOT}/skills/review/scripts/findings-file.mjs init --kind audit --id <area-slug> --title "<area>" --goal "<the user's goal, or general health>"`

- `created: false`: the area has an audit. Run `render`, read the Markdown,
  and continue where it stopped, instead of auditing again:
  - `awaiting` is not 0: findings still wait for their vote. Continue at
    the vote (step 3, item 6).
  - else `ungrouped` is not 0: voted findings are in no candidate yet.
    Continue at step 4.
  - else `candidates` or `bugs` is not empty: continue at the first stop
    of step 4 with them.
  - Only when all of them are 0 or empty is nothing open: say so, and ask
    whether to audit the area again.
- `old` is a path: an audit file from before this format. Say in one line
  that it stays where it is, and that its states (`[p]`, `[x]`, `[~]`) do
  not carry over to the new audit.
- An exit 1 gives its reason: show it and stop.

## 3. Audit

The audit runs on the review's roles: finders on the area's checklist
items, the security reviewer where the files reach a trust boundary, and
verifiers that vote on each finding before the user sees it.

1. When the area's `CLAUDE.md` has a `## Dead-code check` block, run its
   command from that file's folder, and write the command, its exit code and
   its output to `$TMPDIR/refactor-<area-slug>-dead-code.txt`: the roles are
   read-only and never run it.
2. Run `node ${CLAUDE_PLUGIN_ROOT}/skills/review/scripts/select-reviewers.mjs --audit <path>...`
   with the area's paths. It prints the area (in parts when its items need
   more than one finder set), each part's `items` and `roles`, and the
   agent count. When `agents.over` is true, ask one time before you go on:
   give the count and the budget, and offer to run it all or to narrow the
   area.
3. Create one step folder for each role of each part, one at a time:

   ```bash
   node ${CLAUDE_PLUGIN_ROOT}/scripts/role-step.mjs <role> --run <area-slug>-audit --head "$(git rev-parse HEAD)" --base "$(git rev-parse HEAD)" --repo "$(git rev-parse --show-toplevel)" --model <model>/<effort> --stdin <<'JSON'
   { "params": { ... } }
   JSON
   ```

   A `finder` request for each finder in the part's `roles`, with `params`:
   `mode: "audit"`, `area: { name, files }`, `items` (the `body` paths of
   the part's `items`), `standards` (`${CLAUDE_PLUGIN_ROOT}/principles/core.md`,
   `${CLAUDE_PLUGIN_ROOT}/principles/code.md` and the area's `CLAUDE.md`),
   `notes` (the user's goal), and `dead-code` (the file of 1., when there is
   one). A `security-reviewer` request when the part's `security` is not
   null, with the same `params` plus `boundary` (the part's `boundary` and
   `security`).
4. Launch every role in **one message**, in parallel. Each is an `Agent`
   call with `subagent_type` `mochi:finder` or `mochi:security-reviewer`,
   the `model` and `effort` of its entry in `roles`, the step folder as the
   whole prompt, and a description that starts with the role and `audit`
   (`finder (sonnet/medium) — audit api/billing`). When an agent type is not
   available, launch a general-purpose agent told to follow its file in
   `${CLAUDE_PLUGIN_ROOT}/agents/` with that step folder.
5. Merge every folder:
   `findings-file.mjs merge --kind audit --id <area-slug> --round 1 <step folder>...`.
   It checks each result first. When one fails, it records nothing and names
   each folder that failed: name it in the report, and merge the others.
6. **The vote.** Run `findings-file.mjs candidates --kind audit --id <area-slug> --round 1`.
   Its `agents` gives the verifiers that start now (`voters`), the most
   that all the stages of the vote can start (`most`) and the budget. Add
   `voters` to the agents that this audit already ran (`agents.planned` of
   2.). When that is above the budget, ask before you launch the verifiers,
   also in autonomous mode: give this count, the count with `most` in place
   of `voters` and the budget, and offer to vote on all of them or on as
   many as the budget leaves, Important first. A yes to vote on all of them
   covers the count with `most`. A finding that is not voted now stays in
   the file as unverified, under Later, and cannot become a candidate; a later `/mochi:refactor` of the area offers its
   vote again. Then create `voters` `verifier` requests (the vote's first
   stage) for each candidate that is voted now, the
   first on the first model of `models`, the next on the next, with
   `params`: `finding` (its ID), `claim` (the candidate's `finding` object
   as it is), `standards` (`${CLAUDE_PLUGIN_ROOT}/principles/core.md` and
   the owning `CLAUDE.md` of each of the area's files (the nearest one above each file, each one once)) and `may-run-tests: true`. An audit has no diff:
   give none. Never give a verifier the finder's result or another vote.
   Launch every verifier in one message as `mochi:verifier`, and record
   every folder:
   `findings-file.mjs vote --kind audit --id <area-slug> --round 1 <step folder>...`.
   It checks each result first, and `rejected` names each one that is no
   vote: never count its verdict yourself. Its `next` lists each finding
   that the votes leave open: create `voters` more verifier requests for
   each entry, one on each of its `models`, launch them in one message,
   and run `vote` again, while `next` is not empty, at most as many more times as the vote has voters
   (`voters.per-important` of `select-reviewers`: 3 at standard and
   deep). Before you launch them, add them to the agents of this audit: when the total is above the budget
   (or above the count the user said yes to, when they said yes to more),
   ask, also in autonomous mode.

## 4. Group into candidates

Read the findings with `findings-file.mjs open --kind audit --id <area-slug>`.
A finding of a bug class (wrong behaviour: `bug.*`, `security.*`, `data.*`,
`perf.*`, `a11y.*`, `tests.unprotected-*`, `code.looks-wired-but-dead`) is a
bug, for `/mochi:fix-bug`: `render` lists it apart, 🔴 Critical for a
security finding and 🟠 High otherwise, and never as a candidate.

Merge the other findings into refactor candidates, one concept each, and
record each one:

`findings-file.mjs candidate --kind audit --id <area-slug> --title "<the concept>" --findings <id,id> --cost "<cost today>" --files <path,path> --pinning covered|partly|none --size S|M|L --grade high|medium`

- **Cost today**: the change it makes harder or the bug it invites, in one
  line. A rule broken at no cost today stays out of the candidates: its
  finding goes to the Later list on its own.
- **Files** and the production subsystems they cross.
- **Pinning tests**: whether existing tests protect the behaviour it touches
  — covered, partly, or none. "None" makes the refactor more expensive; say
  so.
- **Size**: S (one file or seam), M (a few files, one subsystem), or L
  (crosses subsystems).
- **Grade**: `high` when it invites a bug in data, money, or access, or
  taxes every change to the area; `medium` otherwise.

Then run `findings-file.mjs render --kind audit --id <area-slug>` and read
the Markdown it writes: the `Open:` counts, the bugs, the candidates in rank
order (grade, then the smaller size), the Later list (🔵 Minor) and the
findings the vote dropped.

Show the user the `Open:` counts, the bugs, the candidates in rank order,
each line starting with its grade, and the dropped findings in one line
each. Say in one line that each Important finding was voted on, and that a
nit behind a candidate is checked when the user picks it. This is the
**first stop**: the user picks the candidates.

## 5. Plan

First confirm the nit findings behind the picked candidates against the
code. A candidate left with no finding that holds is marked
`findings-file.mjs mark --kind audit --id <area-slug> <R-n> --state skipped --reason "<why>"`,
and the user hears why.

Group the picked candidates: candidates that can be accepted or reverted
without each other get separate plans. Run the `plan` skill once per group,
with the request "refactor: <candidates>; behaviour must not change" and the
audit file path. Each plan's approval is the **next stop**.

Ask before planning a size L candidate: it needs coordinated edits across
subsystems, so describe the files, why a narrower refactor would be
incomplete, and the risk.

Mark each planned candidate with `mark ... <R-n> --state planned`, and run
`render` again.

## 6. Hand over

Report, briefly:

- the audit file path and the candidates left open;
- the plans written, in the order to build them, each with its command:
  `/mochi:build .mochi/plans/<date>-<slug>.md`;
- the bugs found, for `/mochi:fix-bug`.

Build one plan at a time. Each build commits and pushes its own slices, so
each refactor can be reverted on its own.

End the hand-over with the line that
`node ${CLAUDE_PLUGIN_ROOT}/scripts/cost-line.mjs --repo "$(git rev-parse --show-toplevel)" --since <start time>`
prints, with `--also bar-raiser=opus` for each plan: the audit's roles are
counted from their step folders.

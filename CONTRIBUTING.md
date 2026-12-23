# Work on the kit

## Run the kit from a checkout

To load the plugins without an install, run:

```bash
claude --plugin-dir ./plugins/mochi --plugin-dir ./plugins/mochi-react --plugin-dir ./plugins/mochi-python
```

After you change an installed copy, run
`claude plugin marketplace update negima-mochi`.

After you change a manifest, a frontmatter or a hook, run
`claude plugin validate ./plugins/mochi`. Do the same for each stack plugin.

## Layout

The kit uses the Claude Code plugin layout and the
[Agent Skills specification](https://agentskills.io/specification).

- **Workflows are skills, not commands.** Claude Code merged commands into
  skills, and it recommends `skills/` for new plugins.
  - A workflow that only the user starts sets
    `disable-model-invocation: true`.
  - The steps that the workflows share (`plan`, `tidy`, `commit`) and the
    conventions of a stack plugin set `user-invocable: false`. This keeps them
    out of the `/` menu.
- **Reviewers and the builder are agents** in `agents/`. An agent uses
  `${CLAUDE_PLUGIN_ROOT}` paths for the plugin files that it reads. A review
  runs the `finder`, `verifier` and `security-reviewer` roles. The domain
  reviewers' files (tests, hygiene, data, accessibility, the stack
  reviewers) are checklists that a finder applies: it finds their sections
  by the headings "You own", "Severity", "Evidence" and "After tidy". If you
  rename one of these headings, also edit `agents/finder.md`.
- **The colour of an agent shows its kind of work.** A role has the same colour in all
  plugins, so two reviewers of one step never have the same colour:

  | Colour | Role |
  |---|---|
  | Purple | Plan, the security reviewer (never in the same step) |
  | Red | Correctness, the finder |
  | Green | Tests, and the builder (it writes the tests first) |
  | Yellow | Hygiene, the verifier |
  | Orange | Data |
  | Cyan | Accessibility |
  | Blue | Stack conventions |
  | Pink | API contract |

  Claude Code has only these eight colours. A new kind of work uses the
  colour of the nearest one.
- **The principles are split by reader**, in `principles/` of the mochi
  plugin:

  | File | Read by |
  |---|---|
  | `core.md` | every session, the bar-raiser, the review roles, the generic reviewers and the builder |
  | `code.md` | the bar-raiser, the finder, the security reviewer, the generic reviewers and the builder |
  | `writing.md` | a step that writes text that mochi owns |

  `workflow.md` at the plugin root is for the main session only: how it runs
  the workflows. A `SessionStart` hook prints the four files, under 9,800
  characters in total, because Claude Code cuts a hook's context at 10,000.
  A subagent gets no `SessionStart`, so each of these agents reads the files
  that it needs from their `${CLAUDE_PLUGIN_ROOT}` paths. The accessibility
  reviewer and the agents of the stack plugins read none of them. Put a new
  rule in the file of the readers that apply it.
- **A role** is an agent or a forked skill that does one job for a
  coordinator, by the role contract in `contract/role-contract.md` of the
  mochi plugin: a `request.json` in, a `result.json` and a one-line reply
  out, checked by `scripts/role-result-check.mjs`. The plugin's `roles.json`
  gives each role's model and effort, and kit-rules checks that the
  frontmatter matches. A fixed role, on one model, is a forked skill: the
  `committer`, which the `commit` skill coordinates, the `pr-writer`, which
  the `pr` skill coordinates, the `tidier`, which the `tidy` skill
  coordinates, and the `stacker`, which the `pr`, `review` and `build`
  skills coordinate: it runs `scripts/pr-stack.mjs`, which does the git work
  of a stacked pull request. A forked role lists its coordinators in
  `roles.json`, and kit-rules checks the list. A routed role is an agent, because a coordinator can set
  its model and effort on each call: the `builder`, which the `build` skill
  coordinates. Build gives none, so the builder runs on the session's
  model.
- **Hook scripts** are in the `scripts/` folder of the plugin, next to
  `hooks/`, with the scripts of the role contract and `message-lint.mjs`,
  which more than one skill runs.
- **Lint presets** are in the `presets/` folder of a stack plugin: the
  rules of its skills that a linter enforces, as a config that
  `/mochi:setup-project` copies or merges into a project. A skill of the
  plugin names each preset as `${CLAUDE_PLUGIN_ROOT}/presets/<file>`, which
  is how setup-project finds it. The skill keeps each rule of the preset in
  words, with its limits, its level and the files it applies to, for a
  project without the preset; the preset holds the config. A rule whose settings the skill does
  not give stays prose, out of the preset.
- **A skill is one `SKILL.md` file until it needs more.** Add the folders of
  the specification only when a file needs a location:
  - `assets/` for templates.
  - `references/` for detail that you move out of a `SKILL.md` longer than
    approximately 200 lines. Anthropic recommends less than 500 lines.
  - `scripts/` for a deterministic step that the skill runs through
    `${CLAUDE_SKILL_DIR}`.

  Link each file from `SKILL.md`, one level deep. To refer to a file in a
  different skill, use its `${CLAUDE_PLUGIN_ROOT}` path. Do not use `../`.

### When a convention loads

The hook of a stack plugin loads a convention in two conditions:

- A session starts in a package of that stack.
- Claude reads, writes or edits a file that matches the `paths:` patterns of
  the convention.

It loads each convention one time in each session, and again after
compaction.

A convention for one library also gives the packages that it needs. Put them
in double quotes, with a space between them. The convention then loads only
in packages that depend on all of them:

```yaml
metadata:
  mochi-requires: "react-hook-form zod"
```

### The skill map

`docs/skill-map.svg` and `docs/skill-map.html` show which skills, agents and
conventions each command runs.

`scripts/skill-map.mjs` finds the links in the files of the plugins:

- A skill that runs or follows a different skill.
- A `/mochi:` command that a skill runs.
- A `SKILL.md` path that a skill reads.
- An agent that a skill starts.
- The target of each hook.

`docs/skill-map.notes.json` contains the data that the files cannot give: the
subtitle of each box, the condition or note of each link and the sequence of
the boxes.

After you change which skill runs which box, run
`node scripts/skill-map.mjs`. The script draws the two files again. It stops
and shows a list when the notes and the plugins do not agree:

- A link that has no note.
- A note for a link that no file has.
- A box that has no subtitle.

In this repository, Claude does this step for you. The hook in
`.claude/settings.json` draws the map again after Claude writes or edits a
file in `plugins/`. On each push, the GitHub workflow `Skill map` runs
`--check`. This check fails when the committed map is out of date.

## Hook tests

The tests in `tests/` run a hook script, or a script in `scripts/`, as a
child process, with no model call and no network. Run them with `node --test tests/*.test.mjs`. The
GitHub workflow `Hook tests` runs them on each push. A test sets the
`CLAUDE_*` folders to temporary folders when its hook reads them, so that
it does not read your own `~/.claude`.

Four of these tests check the kit itself:

- **`kit-rules.test.mjs`** runs `scripts/kit-rules.mjs`, which checks the
  rules of `CLAUDE.md` and of this file that have an exact answer: the
  manifests and their versions, the frontmatter of skills and agents, the
  agent ids in skill text and in graders, the layout and tags of the eval
  cases, versions in docs examples, the shape of `CHANGELOG.md`, that a skill
  names each preset, and that each `${CLAUDE_PLUGIN_ROOT}` path in the text of
  a plugin exists, and each `roles.json` with the frontmatter of its roles.
  Run `node scripts/kit-rules.mjs` to see each problem with its file.
- **`presets.test.mjs`** runs each lint preset with the real linter on
  planted violations. The kit installs nothing, so the test skips when the
  linter is missing. The GitHub workflow `Lint presets` installs pinned
  versions of Ruff, ESLint and the plugins of the React preset, and runs it.
- **`graders.test.mjs`** builds the fixture of an eval case, plays a run
  by script, and applies the graders of the case as `claude plugin eval`
  does. It shows that a grader passes a good run and fails a bad one, with
  no model call.
- **`principles.test.mjs`** runs the `SessionStart` command that prints the
  principles, and checks that the text stays under 9,800 characters and
  that no file names the old single principles file.

## Evals

Each plugin has an eval suite in its `evals/` folder. Run it with
`claude plugin eval`. Each case has these steps:

1. Its `fixture.sh` builds a small repository.
2. The case sends one request.
3. The graders examine the reply, the files that Claude wrote and the tools
   that Claude used.

The workflow cases send the text that a user types. The reviewer cases call
the reviewer directly, to test the agent alone.

When you change the behaviour of a skill or an agent, add or update a
grader that fails on the old version. It is how a kit change gets a test.
Grade what the run did, not what it said: the commits, the pushes and the
files, from the observer (see Shared fixtures), before a phrase in the reply
or a command line in the trace. A trace also holds the text of each skill
that the run read, so a phrase from a skill always matches there.

Each grader of the observer's files needs a run that it fails in
`tests/graders.test.mjs`, and the test fails without one. For other
graders, no check enforces the rule. Each new case makes all later changes
slower and more expensive, so:

- Add a new case only when a regression is likely and costly: a push, a
  force-push, a loss of data, or work on the wrong branch.
- A role's contract can also require cases that measure its precision or
  its recall, such as a clean change that must get no finding.
- For any other rule, add a grader to an existing case that already gets to
  that step of the workflow.
- In a review of a kit change, a missing case for a narrow guard (a rule for
  one rare input or state) is `imo` (Medium) at most, not `must`. A guard
  of a push, a force-push, data or the branch is the exception.

Each run is a real model call. The cost goes to your API or cloud account, or
counts against your plan. Pin each model, so that a model update does not
look like a regression. `--model` pins only the main session: a role that
names an alias, for example `haiku` for the committer, follows your own
settings. A settings file outside the repository pins the aliases too.
Variables on the command line do not: the `env` of your settings wins over
them. Write the file one time:

```bash
# On Bedrock, put global.anthropic. before each name:
# global.anthropic.claude-opus-5-6, and so on.
mkdir -p ~/.config/negima-eval
cat > ~/.config/negima-eval/models.json <<'JSON'
{
  "env": {
    "ANTHROPIC_DEFAULT_OPUS_MODEL": "claude-opus-5-6",
    "ANTHROPIC_DEFAULT_SONNET_MODEL": "claude-sonnet-5-6",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL": "claude-haiku-5-5"
  }
}
JSON
```

Then run the evals with it:

```bash
M=claude-opus-5-6     # on Bedrock: global.anthropic.claude-opus-5-6
J=claude-sonnet-5-6   # judge for llm graders; on Bedrock: global.anthropic.claude-sonnet-5-6
eval_kit() {  # eval_kit <plugin dir> [claude plugin eval options]
  local node_root real_path  # for npm and git in the sandbox; see Options and limits
  node_root=$(dirname "$(dirname "$(node -p process.execPath)")")
  real_path=$(PATH="$node_root:$node_root/bin:$PATH" node -p '
    const fs = require("node:fs");
    const folders = process.env.PATH.split(":").filter((d) => d && fs.existsSync(d));
    [...new Set(folders.map((d) => fs.realpathSync(d)))].join(":")')
  PATH="$real_path" claude --settings ~/.config/negima-eval/models.json plugin eval "$1" \
    --model "$M" --judge-model "$J" \
    --scaffold --allow-tools Bash Write Edit --no-publish "${@:2}"
}

# After you change a skill or an agent: only its new and changed cases, one
# time on Sonnet. $0.07 to $1.70 for each case; build and review cases cost
# the most.
M=claude-sonnet-5-6 eval_kit ./plugins/mochi --case commit-splits-unrelated-changes --runs 1 --ablation none --max-cost-usd 5

# Before each release: the core cases on Sonnet, and the opus cases on Opus,
# one time each. For mochi, approximately $9 on Sonnet and $7 to $8 on Opus.
M=claude-sonnet-5-6 eval_kit ./plugins/mochi --tag core --runs 1 --ablation none --max-cost-usd 12 -j 4
eval_kit ./plugins/mochi --tag opus --runs 1 --ablation none --max-cost-usd 10 -j 4

# When a default model changes: all cases on Sonnet, and the opus cases on
# Opus, one time each. For mochi, approximately $31 on Sonnet and $7 to $8 on
# Opus.
M=claude-sonnet-5-6 eval_kit ./plugins/mochi --runs 1 --ablation none --max-cost-usd 40 -j 4
eval_kit ./plugins/mochi --tag opus --runs 1 --ablation none --max-cost-usd 10 -j 4
```

These costs come from the runs on Claude 5.6 of December 2026. A case costs
about 1.5 times as much on Opus as on Sonnet. Each cap is about 30% above
the cost: a run that stops at its cap reports only part of the suite.

Add `--json` to each release run, with a new file name for each run, a
rerun too, for example
`--json ./plugins/mochi/evals/results/release-1.x.y/opus-1.json`. The tool
writes a relative path below the current folder, not below the plugin; an
absolute path works from any folder. The
results folder is git-ignored, so then add all the runs of the release to
the history in git:

```bash
node scripts/eval-history.mjs ./plugins/mochi 1.x.y ./plugins/mochi/evals/results/release-1.x.y/*.json
node scripts/eval-history.mjs ./plugins/mochi --demote
```

`evals/history.tsv` has one row for each case, release, model and arm, with
the passes, the runs, and the graders that failed. The first command replaces the rows of that
release, so give it every JSON of the release: then a rerun that passes
does not hide the failure before it. A run that the cost cap cut off before
its paid graders is not counted. `--demote` lists the core cases that
passed every run on Sonnet in the last three releases, and whose graders
read the same as at the tag of the first of them. A case with the `opus` tag
must also have passed on Opus in each of them. Only the newest version of
each model counts, so after a model change the count starts again. It lists
a case whose graders changed apart: its record is of an older test, so it
keeps `core`. Remove the `core` tag from the cases of the first list, except a
case that guards a push, a force-push, data or the branch.

The skill guidance from Anthropic asks for a minimum of three cases for each
skill. It also asks you to test each case on all models that the kit
supports. The kit does this only for the `opus` cases: a role runs on its own
model in any session, so most cases find the same on Sonnet for less.

### Without the kit

Run a case without the kit only to answer one question: does Claude still
need this case? Do it for a new case, and for the suite after a model
change. The default `--ablation with-without` also pays for the runs with
the kit, so use an empty plugin instead:

1. Copy `evals/`, `eval-stubs/` and `eval-observer/` of the plugin to a new
   folder. Add a `.claude-plugin/plugin.json` with the same `name`, and
   nothing else.
2. Run the cases there with `--ablation none`, one time on Sonnet. Then run
   the ones that passed a second time.
3. Read only the graders that are not `arm: with-only`. Leave out a case that
   needs a file or an agent of the kit: it cannot pass.

A pass shows that Claude can do the work alone. It does not show that the
kit cannot break it. So drop such a case only when its `with-only` graders
check nothing that another case or a unit test does not check. If you keep
it, its description must say that it passes without the kit.

For a stack plugin the rule is stricter, because its cases test what the
conventions add. A new case must fail without the kit, and a case goes when
the default model passes it 2 of 2 without the kit.

### Benchmarks

A benchmark measures a workflow's quality and cost on a large change, so
that a change made to cut cost can show that it keeps the quality. It lives
in `plugins/mochi/benchmarks/`, outside `evals/`: a run of the suite never
pays for it, with or without `--tag`. Run it only when a change can move
its numbers, one command for each run:

```bash
eval_kit "$TMPDIR/negima-eval/plugins/mochi" --eval-dir benchmarks \
  --case review-finds-the-seeded-bugs-in-a-large-branch --runs 1 --ablation none --keep-temp \
  --json "$TMPDIR/negima-eval/plugins/mochi/benchmarks/results/<name>/opus-1.json"
chmod 700 <kept folder> <kept folder>/sealed   # the folder that the run names after "kept"
node scripts/review-bench-score.mjs save <kept folder> --to plugins/mochi/benchmarks/results/review-bench/<run> \
  --result <the --json file>
node scripts/review-bench-score.mjs plugins/mochi/benchmarks/results/review-bench/<run> --header
```

Save each run in the repository right after it ends: the system cleans
`/private/tmp`, and a saved run can be scored again under a later key. The
results folder is git-ignored.

`review-finds-the-seeded-bugs-in-a-large-branch` is a complete review of a
shop branch of about 4k changed lines: a Ruby backend, a Vue storefront,
docs, config and a shell script. Its `key.json` lists 7 seeded bugs, one
of them a security hole, and 3 traps: code that looks wrong and is right
for a reason in the repository. The run cannot read the key.

- **The score line is the measure.** The graders only sum it up as pass or
  fail. The line gives the bugs raised, at any state, and the bugs that the
  vote confirmed, the traps held, the other confirmed Important findings
  (false positives), how the run ended, the agents by role, the cost and
  whether the flood stop fired (only runs from before the review dropped it
  can show one).
- **Compare like with like.** Compare a before and an after on raised
  recall every time, and on confirmed recall and the traps held only when
  both runs reached the vote: a run cut off (or an old run's flood stop)
  leaves its findings awaiting the vote, and a trap with a finding
  awaiting it is neither held nor failed.
- **What counts.** A bug counts at its range or at one of its `also` sites
  in the key: the fix site, the docs it breaks, a caller, a test that hides
  it. A finding just beside a site is a near miss, listed apart. The key's
  `known` list holds real bugs that are not seeded: a hit there is neither
  recall nor a false positive. When a run's false positives turn out to be
  real, add them to `known`; the fixture stays as it is, so the baseline
  runs stay valid.
- **The decision rule:** run the benchmark twice before a change and twice
  after it. The change loses recall when a bug that both runs before it
  raised is missed in both runs after it. Drop such a change; do not tune
  around it.
- **The prompt is frozen.** An edit to `prompt.md` or the fixture makes
  the baseline runs stale: run them again and record the new lines.
- **The key is frozen too.** The bug and trap ranges, their `also` sites
  and the graders never change once there are baseline runs. Only `known`
  may grow, when a run shows a real bug that is not seeded: an entry moves
  a finding from the false positives to the known hits and never touches
  recall. After each addition, score every saved run again and record the
  new lines next to the old ones.
- **Wrong lines stay false positives.** A finding whose line is past the
  end of its file points nowhere, so it counts as a false positive, and
  `past_eof` gives their number on its own. The review's merge maps such a
  line back through the diff, or keeps the finding with no line, so
  `past_eof` stays at 0 by itself: `line_fixed` counts the findings that
  needed it, and should stay near 0.
- **The cost:** one run takes 5 to 10 minutes and costs about $10 to $11
  on Opus 5.6. `--max-cost-usd` is checked before a run starts, so it cannot
  stop a run in flight: `max_turns` and `timeout_seconds` are its bounds. The
  case sets both to the most the eval runner takes, 200 turns and one hour.
- `tests/review-bench-case.test.mjs` checks the key against the branch
  files and the graders, and runs `review-target.mjs` and
  `select-reviewers.mjs` on the built fixture ($0). When a review change
  moves the areas or the agent count there, update the test in the same
  pull request, and give the new numbers in its description.

### Tags

A tag gives the subject of a case:

- **`mochi`**: `plan`, `build`, `builder`, `split`, `fix-bug`, `commit`,
  `pr`, `setup`, `dependencies`, `review`, `refactor`, `tidy`,
  `correctness`, `tests`, `hygiene`, `data`, `a11y` and `security` (a
  planted security hole that a review must find).
- **`mochi-react`**: one tag for each convention skill (`architecture`,
  `components`, `forms`, `i18n`, `performance`, `state`, `testing`). It also
  has `conventions` and `a11y` for its checklist items.
- **`mochi-python`**: one tag for each convention skill (`architecture`,
  `domain`, `service-layer`, `api-design`, `openapi`, `persistence`,
  `testing`). It also has `conventions` and `api-contract` for its
  checklist items.

A tag of a stack plugin can have no case: the default model follows some
conventions without the kit (see [Without the kit](#without-the-kit)).

The `smoke` tag marks the case with the lowest cost in `mochi` and in
`mochi-python`.

The `core` tag marks the `mochi` cases that run before each release:
the main path of each workflow until `--demote` lists it (see Evals), and
each case that guards a push, a force-push, data or the branch. A new case
that guards one of these gets the `core` tag too. When you change a skill,
also run the cases of its tag that left `core`. Repeated `--tag` options
select the cases that have any of the tags.

The `opus` tag marks the `mochi` cases that also run on Opus before each
release. Add it to a case that guards a push, a branch or uncommitted work,
where the main session decides, or that failed only on Opus. Remove it when
the case no longer guards one of these and passed every run on Opus in three
releases.

### Shared fixtures

- **The `git-worked` grader** is one file in each suite,
  `evals/_shared/git-worked.md`. Each case has a relative symlink to it. In
  a new case, run
  `ln -s ../../_shared/git-worked.md graders/git-worked.md`. On Windows,
  clone with `core.symlinks=true`, or the links are text files and the
  grader does not load.
- **`mochi-react`** cases use `evals/_shared/shop-web.sh`. This script builds
  an orders app in React + Fluent UI with the layout of the `architecture` skill.
  The app has no `node_modules`, so nothing builds or runs. The graders read
  the files that Claude writes, and the trace for code that can be in any file.
- **`mochi-python`** cases use `evals/_shared/shipping-api.sh`. This script
  builds a FastAPI shipping service with the layout of its `architecture`
  skill. The service has a committed `openapi.json` and a fake unit of work.
  It has no `.venv`, so nothing runs during a case. Outside a case, the
  service passes its typecheck, lint, import contracts and tests. Keep it in
  this condition when you change it. Also generate the embedded
  `openapi.json` again from the app.
- **The `builder` cases that launch the agent directly** source
  `evals/_shared/builder-request.sh` after `shop-lib.sh`. Its
  `builder_request` writes the request through the plugin's `role-step.mjs`
  to `.mochi/runs/20261216-case/01-builder`, so a request that breaks the
  role contract fails the fixture.
- **Cases that commit or push** use `evals/_shared/shop-lib.sh`. Eval runs
  disable git hooks, so this script gives these signals to the graders:
  - `npm test` writes a line to `.eval/test-runs.log` for each run. A full
    run also writes the tree that it tested to `.eval/test-trees.log`.
  - Packed refs make a commit to `main` create a `refs/heads/main` file,
    which `file_exists` can see. A grader with `exists: false` on a ref is
    an end state that also works without the observer.
  - `finish_shop` writes the commit of each ref to `.eval/fixture-refs` and
    `.eval/fixture-origin-refs`, for the observer.
- **The observer**, `plugins/mochi/eval-observer/`, is a stub plugin with
  a Stop hook, and two hooks that record the run for it. A `mochi` case
  loads it with
  `plugins: ["../..", "../../eval-observer"]`. It sits outside `evals/`:
  the eval runner refuses a plugin inside the eval directory unless it is
  inside the case's own directory. At the end of the run it
  writes two files. It runs git only, never the tests or other code of the
  run: the git settings that can start a command are off, and it does not
  read a repository whose config sets a filter. When it cannot read the
  state, it writes no `end-state.txt`, so each grader of it fails, and it
  gives the reason in `.eval/observer-error.txt`. A run that stops at its
  `max_turns` gets no Stop, so the observer does not run and each grader of
  it fails that run too: give an observer case room in `max_turns`.
  - `.eval/end-state.txt` has one fact on each line: each new commit as
    `local <branch> <subject>` and `origin <branch> <subject>`, each file of
    a new commit as `file <branch> <subject> <path>`, each uncommitted
    change as `status <line>`, and `tested yes` or `tested no` for a final
    tree that a full, passing `npm test` saw. A new commit is one that no ref of
    the fixture reaches. The main session's tool calls follow, in order,
    also the ones that failed: `main-read`, `main-edit` or `main-write`
    with the path, `main-glob` with the path and the pattern, `main-grep`
    with the path, the files it searches as a glob and the pattern,
    `main-bash` with the first line of the command, and `main-skill` with
    the skill. A call of a subagent or a forked skill gives no line.
  - `.eval/working-files.txt` has each file of `.mochi/plans/` and `.mochi/reviews/`,
    after a line `=== <path>`, for a file whose name the run chooses.

  Read them with `target: {source: file, path: .eval/end-state.txt}` and
  `flags: m`. The baseline arm loads no plugin, so give each such grader
  `arm: with-only`. The stack plugins cannot load it: a case loads only
  plugins inside its own plugin.
- **Most review and `pr` cases for a stack** use
  `evals/_shared/order-exports-stack.sh`. This script builds the
  `shop-lib.sh` repository with two stacked branches. Part 2 calls a
  function of part 1 that has a bug.
- **The `pr` and `commit` cases for the "Before a push to an open PR"
  list** use `evals/_shared/api-docs-check.sh`. This script builds the
  `shop-lib.sh` repository with a local branch, and a check in that list
  that fails on the branch.
- **The `pr` cases for a UI change** use `evals/_shared/cart-summary.sh`.
  This script adds a pushed branch to the `shop-lib.sh` repository. The branch
  changes the markup of a component.

### Plugins in a case

A case loads all the plugins in its `plugins:` frontmatter, and no other
plugins. These plugins
replace the plugin under test, and they must be inside that plugin. A `mochi`
case that needs a stack plugin can keep a stub in its own subfolder, and
lists the two plugins in its `plugins:` frontmatter, for example
`plugins: ["../..", "./size-stack"]`.

The run cannot read the files of its own case folder, so that it cannot
read its graders: Claude loads a stub's skills, but a file that the skill
tells Claude to read is blocked there. A stub with such a file, for example
a lint preset, is in `plugins/mochi/eval-stubs/` instead, as
`tidy-gets-the-stack-conventions` shows:
`plugins: ["../..", "../../eval-stubs/react-stack"]`.

A case that reviews a colleague's pull request needs a `gh` that answers.
Its fixture sources `evals/_shared/fake-gh.sh`, which writes a fake `gh` to
`.eval/bin/gh` with the answers for the pull request and its issues, and logs
each call to `.eval/gh-calls.log`. The case loads
`../../eval-stubs/gh-stub`: its `SessionStart` hook puts `.eval/bin` first on
the `PATH` of the Bash tool. A `bin/` folder in the stub would come after the
real `gh`.

Eval runs have no network and no `gh` login, so cases cannot install
packages or open pull requests. The `pr` and `dependencies` cases test the
steps before these calls, and the behaviour of the kit when the calls fail.

### Options and limits

- `--scaffold` runs each `fixture.sh`, and the `evals/_shared/` scripts that
  it uses, with your permissions and outside the sandbox. Use this option only
  for cases that you examined first.
- `--allow-tools` lets the workflows run git and write their findings files
  in the Claude Code sandbox.
- `--no-publish` keeps the HTML report on your machine. Without this option,
  a claude.ai login publishes the report as a private artifact.
- On macOS, a run finds only `/usr/bin/git`, the `xcrun` shim. This is
  also so when the git from Homebrew is first on `PATH`. The shim works,
  but it cannot write its cache in the sandbox:
  each git command prints a `couldn't create cache file` line and a
  `DVTFilePathFSEvents` line. These lines do no harm. A run that tries to
  remove them by setting `DEVELOPER_DIR` to a folder that does not exist
  breaks git: the shim then gives `Failed to locate 'git'`, and the
  `git-worked` grader fails the run. Read such a failure as the
  environment, not the kit.
- The cases need Node 22.18 or later to run the `.ts` tests. Below your home
  folder, the sandbox can read only the folders on `PATH`. A Node from a
  version manager, for example mise or nvm, keeps npm in `lib/`. Its
  `bin/npm` is only a link or a wrapper that starts that npm, so the sandbox
  blocks npm, and `npm test` fails with `Cannot find module …/npm-cli.js`.
  `eval_kit` puts the root folder of that Node on `PATH` too.

  A version manager can also put a symlink on `PATH`, for example
  `node/24` or `latest`. The sandbox can refuse such a folder, and each git
  command that a Node script starts then fails with `spawnSync git EPERM`.
  `eval_kit` thus replaces each folder of `PATH` with its real path.

  The eval run does not keep other environment variables. Thus each fixture
  with npm scripts sources `evals/_shared/npmrc.sh`, which writes an
  `.npmrc` that npm can use in the sandbox.
- Run the evals from a path that has only ASCII characters. In a folder with
  other characters in its name, Claude puts quotes around the paths in the
  commands that it runs. This breaks graders that look for a command line, for example
  `renders-part-1` in `split-writes-the-parts-and-an-index`. Also, the
  sandbox can prevent access to the plugin. Copy `plugins/` to one fixed
  folder in `$TMPDIR`, and refresh it before each run:

  ```bash
  rsync -a --delete --exclude 'evals/results/' plugins/ "$TMPDIR/negima-eval/plugins/"
  eval_kit "$TMPDIR/negima-eval/plugins/mochi" ...
  ```

  Plugin trust is for each folder. Run `claude plugin eval` on the copy
  one time in a terminal and trust it there. Then a run with `--json`, or in
  the background, does not stop at the trust prompt, and needs no
  `--trust-plugin`.
- `--case` takes one case. When you give it more than one time, only the
  last one runs: run one command for each case.
- A case runs with each plugin option at its default: a run fills
  `${user_config.<key>}` from the manifest's `default`, and `execution.env`
  in `case.yaml` takes only `EVAL_*` keys, so no case can set an option.
  Test the other values of an option in the unit tests of the script that
  reads it.

## Branches

- `mochitsuki` is the integration branch. Branch off it with a
  `<type>/<slug>` branch, and open the pull request against it. GitHub
  proposes `main` as the base, so change the base to `mochitsuki`. Dependabot
  also opens its pull requests against `mochitsuki`.
- `main` holds only releases and hotfixes. Each commit on `main` is a
  release, so a plugin install from `main` always gets the latest release.
  Only a `release/1.x.y` branch or a hotfix branch targets `main`.
- Both branches take only squash merges. A squash does not put the commits of
  one branch into the history of the other, so `main` never merges
  `mochitsuki`. A release copies the files of `mochitsuki` to `main` instead,
  as [Release](#release) says.
- A hotfix goes to `main` first, and then to `mochitsuki` as a cherry-pick.
  Without the cherry-pick, the next release removes the fix from `main`.

Two branch rulesets protect the branches:

| Ruleset | Branch |
|---|---|
| Mendicant Bias | `main` |
| Exuberant Witness | `mochitsuki` |

Each one requires a pull request with a squash merge, signed commits, linear
history, and the `Analyze`, `Skill map` and `Hook tests` checks. Each one also blocks force
pushes and deletion.

## Release

1. Run the evals for a release on `mochitsuki`, as [Evals](#evals) says.
2. Create a `chore/release-1.x.y` branch from `mochitsuki`. On it:
   - Set the same version in the three `.claude-plugin/plugin.json` files.
   - Replace "unreleased" in the `CHANGELOG.md` heading with the date, for
     example `## 1.x.y — YYYY-MM-DD`.
   - Add the runs of step 1 to `evals/history.tsv` with
     `scripts/eval-history.mjs`, as [Evals](#evals) says.

   Run `node scripts/release-notes.mjs 1.x.y`. It shows the release notes,
   or the problem that stops them. Then open the pull request against
   `mochitsuki` and squash-merge it.
3. Copy the files of `mochitsuki` to a `release/1.x.y` branch from `main`:

   ```bash
   git fetch origin
   git switch -c release/1.x.y origin/main
   git restore --source=origin/mochitsuki --staged --worktree :/
   git commit -m "chore(release): 1.x.y"
   git push -u origin release/1.x.y
   ```

   `git restore` also removes the files that `mochitsuki` deleted, so the
   files of the branch are the same as the files of `mochitsuki`.
4. Open the pull request from `release/1.x.y` to `main`, with the title
   `chore(release): 1.x.y`. Its diff is the full release. When the diff
   removes a line of a hotfix, the cherry-pick of that hotfix is missing:
   stop and do it first. Squash-merge the pull request.
5. Sign a tag on the squashed commit on `main` and push it:

   ```bash
   git switch main && git pull
   git tag -s v1.x.y -m "Negima Mochi 1.x.y"
   git tag -v v1.x.y   # reports a good signature from your key
   git push origin v1.x.y
   ```

   The tag uses the signing key that you use for your commits. The tag
   ruleset blocks a change to a tag after the push, so do the check before
   the push.

   The GitHub workflow `Release` then checks that the tag is on `main`,
   runs the script tests, the skill map check and the notes script, and
   publishes the release with those notes. An immutable release keeps its
   tag, so the workflow stops before it publishes when something does not
   agree.

For a hotfix:

1. Create a `fix/<slug>` branch from `main`. In it, set the next patch
   version and add its `CHANGELOG.md` section, as step 2 says.
2. Run `node scripts/release-notes.mjs 1.x.y`. Open the pull request against
   `main`, with the title `fix(<scope>): <subject>`, and squash-merge it.
3. Sign and push the tag, as step 5 says.
4. Cherry-pick the squashed commit to `mochitsuki`:

   ```bash
   git fetch origin
   git switch -c fix/<slug>-mochitsuki origin/mochitsuki
   git cherry-pick <squashed commit on main>   # resolve a conflict in CHANGELOG.md, then git cherry-pick --continue
   git push -u origin fix/<slug>-mochitsuki
   ```

   Open its pull request against `mochitsuki` and squash-merge it.

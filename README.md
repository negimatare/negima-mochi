<div align="center">

<img src="docs/readme/banner.png" alt="Negima Mochi: any idea, well-crafted solutions. A pixel-art mochi types at a desk beside a checklist, a green status light, a cup of coffee and a sleeping cat." width="100%">

# Negima Mochi

**Any idea. Well-crafted solutions.**

[![Latest release](https://img.shields.io/github/v/release/negimatare/negima-mochi?style=flat-square&label=release&color=efe3c8)](https://github.com/negimatare/negima-mochi/releases/latest)
[![Licence](https://img.shields.io/github/license/negimatare/negima-mochi?style=flat-square&label=licence&color=c9a0dc)](LICENSE)
[![Skill map](https://img.shields.io/github/actions/workflow/status/negimatare/negima-mochi/skill-map.yml?branch=main&style=flat-square&label=skill%20map)](https://github.com/negimatare/negima-mochi/actions/workflows/skill-map.yml)
[![CodeQL](https://img.shields.io/github/actions/workflow/status/negimatare/negima-mochi/codeql.yml?branch=main&style=flat-square&label=CodeQL)](https://github.com/negimatare/negima-mochi/actions/workflows/codeql.yml)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-3%20plugins-f0a830?style=flat-square)](#install)

</div>

<br>

Bring Mochi an idea, however rough. It pours a coffee, pins a checklist to
the wall and keeps its hands off the keyboard until the plan holds. Then it
writes the test first, waits for the light to turn green and asks a row of
strict reviewers to look before the pull request opens. The cat sleeps
through all of it.

You type `/mochi:build add a CSV export to the orders page`. The kit gives
Claude the questions to ask, the quality standard for the code and the points
where it must stop for your decision.

---

## How it works

1. **Plan.** Claude asks one round of questions. Then it writes a plan to
   `.mochi/plans/`, with acceptance scenarios, verified facts and the slices to build.
2. **Challenge.** A bar-raiser agent examines the plan before Claude writes
   code.
3. **Approve.** Claude opens an HTML view of the plan with a data-flow
   diagram. For a frontend change, the view also shows each screen before and
   after the change. You approve the plan.
4. **Build.** Each slice starts with a test that fails because the behaviour
   does not exist yet. Claude writes the code and runs the typecheck, lint and
   tests of your project. Then it tidies the code that it changed. It commits
   each slice and pushes it to a feature branch. It never pushes to the default
   branch.
5. **Review.** Finders on different models look for bugs in the branch,
   with the checklist items that the branch's diff triggers: tests, data,
   accessibility, false claims and the conventions of your stack.
   A security reviewer checks each trust boundary. Verifiers vote on each
   finding, so that a false one does not reach you. Each finding is
   Important, a Nit, or Pre-existing. You select the findings to fix.
6. **Pull request.** Run `/mochi:pr`. It writes a short body with a TL;DR
   and the reasons, and it opens the pull request as a draft.

---

## Install

Run these commands in the project where you want to use the kit:

```bash
claude plugin marketplace add negimatare/negima-mochi
claude plugin install mochi@negima-mochi --scope local
claude plugin install mochi-react@negima-mochi --scope local   # React + Fluent UI projects only
claude plugin install mochi-python@negima-mochi --scope local  # FastAPI services only
```

The `--scope local` option writes the install to
`.claude/settings.local.json`. Git ignores this file, so the install has no
effect on your team.

The marketplace follows the `main` branch, which holds only releases. To stay
on one release, add its tag from the
[releases](https://github.com/negimatare/negima-mochi/releases) to the
marketplace source. Replace `v1.x.y` with that tag:

```bash
claude plugin marketplace add negimatare/negima-mochi#v1.x.y
```

To move a pinned install to a different release:

1. Remove the marketplace with
   `claude plugin marketplace remove negima-mochi`. This also uninstalls its
   plugins.
2. Add the marketplace again with the new tag.
3. Install the plugins again, with the same commands as before.

Then run `/mochi:setup-project` one time. This command writes a short
`CLAUDE.md` with the commands that your project really uses for verification,
and the commands of your pull request CI to run before a push. It also makes
sure that each command works. With a stack plugin, it adds that plugin's lint
preset to your ESLint or Ruff config, after you agree. It also drafts a
`REVIEW.md`: the paths where each change gets the deepest review, and the
files a review skips.

| Plugin | Contents |
|---|---|
| `mochi` | The workflows, the working principles, the review roles and checklist items, and a dependency policy. It works with all languages. |
| `mochi-react` | Conventions, review checklist items, and lint and test hooks for React with Fluent UI v9 and Griffel. It has no commands. It extends the `mochi` workflows. |
| `mochi-python` | Conventions, review checklist items, and lint and test hooks for FastAPI services: vertical slices (each with a Cosmic Python domain model inside), REST rules and a committed OpenAPI spec. It has no commands. It extends the `mochi` workflows. |

The kit adds no MCP servers, no hosted review and no CI changes. Its hooks run
only local commands. It uses only the tools that your project has installed.
A hook keeps its reviewers read-only: they change no file of your project, and
run its tests only in a scratch copy. Another hook runs the committer, the
tidier, the PR writer and the stacker only on a request from the skill that
coordinates it: `commit`, `tidy`, `pr`, or for the stacker `pr`, `review` or
`build`. It also holds a skill of your project whose name is `committer`,
`tidier`, `pr-writer` or `stacker`.

---

## Commands

| Command | Use it to | It stops for you to |
|---|---|---|
| `/mochi:setup-project [folder]` | Prepare a project or a package | Approve its `CLAUDE.md` and `REVIEW.md` |
| `/mochi:build <request or plan>` | Build a feature or a change | Approve the plan, then select the review findings |
| `/mochi:refactor <area> [goal]` | Improve code without a change in behaviour | Select the candidates, then approve each plan |
| `/mochi:fix-bug <report>` | Fix a bug, test first | Confirm the cause and the fix |
| `/mochi:review [PR or branch]` | Review any change | Select the findings to fix, after one round over all areas |
| `/mochi:pr` | Open the pull request, or restack a stack, with `gh stack` when you have it | Approve the body, select its comments and approve each force-push |
| `/mochi:split <plan>` | Divide a plan that is too big into parts, with one pull request for each part | Accept the parts, and select: in order or stacked |

Write a request as you write a brief for a colleague. Include the decisions
that you made and the work to skip. [docs/workflows.md](docs/workflows.md)
gives the steps of each command.

### The skills and agents of each command

![The skills, agents and conventions that each command runs](docs/skill-map.svg)

A dashed line shows a link that applies only when a condition is true. Open
[docs/skill-map.html](docs/skill-map.html) in a browser. Move the pointer onto
a command to see its links. Move the pointer onto a line to see its condition.
The page also shows all links in a table.

---

## Automatic behaviour

- Each session starts with the working principles in its context. A new
  session, and one after `/clear`, shows a banner with a random persona of
  your `persona_pack` and its tagline. To hide the banner, set
  `MOCHI_BANNER=0`.
- Below the persona, the banner shows the branch. When the branch has a plan
  in `.mochi/plans/`, it also shows the plan and the slice that the build
  is at. In a terminal with fewer than 80 columns, the banner has no box and
  leaves these lines and the update notice out.
- The top border of the banner shows the version of each mochi plugin that is
  installed for the project. When a newer release is on GitHub, the bottom
  border shows it, for example `↑ 1.x.y is out`. To get the latest release,
  the banner sends one request to the GitHub API each 12 hours at most. To
  stop this request, set `MOCHI_UPDATE_CHECK=0`.
- The principles set how Claude writes. The text that mochi owns, for
  example plans, commit messages and pull requests, is in
  [STE](https://www.asd-ste100.org/), in a UK English tone. A code comment is the
  last resort: Claude first makes the code clear with names.
- Before a command adds or upgrades a package, the kit asks for permission. The
  prompt tells you the checks of the dependency policy. An install from the
  lockfile does not need permission.
- In a React + Fluent UI package, `mochi-react` adds its conventions to the
  context. It does this when a session starts in the package, or when Claude
  reads, writes or edits a file that a convention covers. A Bash command that
  names the package, or a file in it, counts too. It runs ESLint `--fix`
  after each edit. Before Claude ends a turn, it runs the verification of the
  package: the commands of its `CLAUDE.md` Verification block, or, without a
  block, `typecheck` and `test`.
- In a FastAPI package, `mochi-python` does the same with the tools in the
  virtualenv of your project. It runs Ruff `--fix` after each edit. Before
  Claude ends a turn, it runs the commands of the Verification block, or,
  without a block, the type checker (pyright or mypy), the import-linter
  contracts and pytest.
- The two plugins lint an edit that Claude makes through Bash only when Claude
  Code lists the changed files. It does this in auto mode and in
  `bypassPermissions` mode, when it tells Claude to edit through Bash. For the
  other modes, set `"bashEditDiffEnabled": true` in your user settings. The list
  is a beta of Claude Code and can miss a file.
- The Verification block is the first `bash` block under
  `## Verification` in the nearest `CLAUDE.md`, as `/mochi:setup-project`
  writes it. Each command runs from the folder of that `CLAUDE.md`. Only the
  nearest `CLAUDE.md` counts: when it has no block, the stack plugin runs its
  own checks. Each command must end, and exit 0 when the checks pass: a
  watcher is stopped at the deadline and reported as not finished, and
  pytest with no tests exits 5, so write `pytest || [ $? -eq 5 ]` for a
  project that has no tests yet. A `uv run` in the block does not sync or install
  first. When a React package and a FastAPI package share one `CLAUDE.md`,
  both plugins run its block at the same time: give each package its own
  `CLAUDE.md`. To keep the plugins' own checks, set
  `MOCHI_VERIFY_FROM_CLAUDE_MD=0`.
- Autonomous mode is off by default. Turn it on for one request with the
  word `autonomous`, for example `/mochi:review this branch, autonomous`,
  or for each session with the plugin option: `/plugin`, then **Configure**
  on mochi, or
  `echo '{"autonomous":"true"}' | claude plugin configure mochi@negima-mochi --values-stdin`.
  The skills then take the recommended answer at their reversible stops:
  they proceed when the bar-raiser gave no `must`, fix each
  Important finding, and take a split in order. They
  report each choice. `/mochi:build` still pushes its feature branch, as it
  does without the mode. Any other push, a pull request, a comment, a
  force-push and an install still ask. Say `ask me` to turn it off for one
  request.
- Three plugin options keep a review cheap. Set them in `/config`, or with
  `echo '{"review_depth":"deep"}' | claude plugin configure mochi@negima-mochi --values-stdin`.
  Claude Code keeps them in your user settings, so a repository cannot
  change them.
  - `review_depth` (default `standard`): the deepest review that
    `/mochi:review` and `/mochi:build` start on their own. A sensitive
    path of `REVIEW.md` asks for deep, but stays at this ceiling, and the
    review says so in one line. Ask for `deep` in the request to get it. A
    `depth` in the repository's `cardinal.json` is the lowest depth, and it
    wins over this option.
  - `review_models` (default `cheap`): `cheap` runs every finder and
    verifier on Sonnet, and only the security reviewer on Opus. `balanced`
    uses the kit's review presets. `thorough` goes one step up each role's
    model ladder.
  - `review_agents` (default `16`): the agents that one review round may
    start, from finders to verifiers. Above it, small areas of one language
    merge. When they still do not fit, the review asks before it starts more.
    A vote runs in stages, and each stage counts when it starts.
  - `build_model` (default `cheap`): the model of the builder, which writes
    the code in a build and in a review's fix round. `cheap` runs it on
    Sonnet at high effort, `balanced` on Opus at medium, `thorough` on Opus
    at high. After an escalation, a retry can go one step up.
- The `persona_pack` option (default `sekiro`) picks the names that the
  banner and the flows show next to each role: `sekiro`, `halo`,
  `sao-alicization`, or `none` for bare role IDs. Set it as you set the
  review options. A name is
  for display only and never goes into a role's prompt, so a role works the
  same in every pack. To make your own pack, copy
  `plugins/mochi/personas/sekiro.json` to
  `~/.config/negimatare/personas/<id>.json`, then change its `id` and its
  names. A role that it leaves out shows its role ID. The `tagline` of a role
  and the `accent` colour of the pack (`#rrggbb`) are optional: the banner
  shows them.
- Each flow (build, review, refactor, fix-bug, pr) ends with one line: the
  agents it ran, by persona name, role and model, and the review depth.
- Mochi keeps its plans, findings files and role steps in `.mochi/`, which
  ignores itself in git. An old `.plans/` or `.reviews/` from an earlier
  version moves there when a session starts, and Claude Code says so in one
  line. The stack plugins register in
  `${XDG_STATE_HOME:-~/.local/state}/negima-mochi/`, outside the repository.

---

## Reviewers

A review runs three roles: `finder` (looks for bugs), `verifier` (votes on
one finding) and `security-reviewer` (checks the trust boundaries). The
refactor audit runs the same three roles on an area as it stands. The
transcript shows each agent's persona name, role and model, for example
`Ashina no Tengu · finder (sonnet/high) — Ruby app/`.

| Agent | Checks | Plugin |
|---|---|---|
| `finder` | Bugs in one area: logic, error paths, async state, copied flaws, false claims | `mochi` |
| `verifier` | One finding: confirms or refutes it against the code | `mochi` |
| `security-reviewer` | Trust boundaries: input, owner checks, secrets, paths, URLs and queries built from input | `mochi` |
| `bar-raiser` | The plan, before Claude writes code | `mochi` |

A review gives its finders the checklist items that the diff triggers,
from `checklist/items.json` in `mochi` and in each stack plugin: tests,
data, performance, false claims and dead code that looks wired, and
accessibility in `mochi`; Fluent accessibility and React conventions in
`mochi-react`; FastAPI conventions and the API contract in `mochi-python`.
A stack item replaces the generic item it names.

---

## Under the hood

<details>
<summary><b>Where the rules come from</b></summary>

When two sources have different rules, the first source in this list has
priority:

1. The `CLAUDE.md` of your project.
2. The stack plugin.
3. The [mochi principles](plugins/mochi/principles/).

Claude uses the current code only for consistency, and never as the quality
standard. When two sources do not agree, Claude tells you and asks for a
decision.

</details>

<details>
<summary><b>Structure</b></summary>

```
.claude/                settings.json: draws the skill map again after Claude writes or edits a file in plugins/
.claude-plugin/         marketplace.json: the three plugins of the negima-mochi marketplace
plugins/                one folder for each plugin: mochi, mochi-react, mochi-python
  mochi/principles/     the working principles, one file for each reader: core, code, writing
  mochi/workflow.md     how the main session runs the workflows
  mochi/contract/       the role contract: its spec and its JSON schemas
  mochi/roles.json      each role of the plugin, with its model and effort
  */skills/             one workflow or convention in each folder, as a SKILL.md
  */agents/             the reviewers, and the builder that writes each slice
  */hooks/, */scripts/  hooks.json and its Node scripts, and the role contract scripts: they load conventions, run lint and
                        verification, check new dependencies and show the session banner
  */presets/            the lint presets of a stack plugin, which /mochi:setup-project adds
  */evals/              claude plugin eval cases, each with a fixture.sh and graders
docs/                   workflows.md and the skill map (svg, html, notes)
docs/readme/            the images of this README
extras/                 an optional context status line
scripts/                skill-map.mjs: draws and checks the skill map
.github/                the Hook tests, Lint presets, Skill map and CodeQL workflows, Dependabot, issue and pull request templates
```

</details>

<details>
<summary><b>Development</b></summary>

To load the plugins from the checkout without an install, run:

```bash
claude --plugin-dir ./plugins/mochi --plugin-dir ./plugins/mochi-react --plugin-dir ./plugins/mochi-python
```

[CONTRIBUTING.md](CONTRIBUTING.md) tells you how to validate the plugins,
update the skill map and run the eval suite.

</details>

---

## More

- [docs/workflows.md](docs/workflows.md): the steps of each command, the rules
  for branches and commits, and a repository with a frontend and a backend.
- [extras/](extras/README.md): an optional status line. It shows how full the
  context is and when to run `/compact`.
- [CHANGELOG.md](CHANGELOG.md): the changes in each release.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): the rules of behaviour for all participants.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to work on the kit, its layout and
  its eval suite.
- [SECURITY.md](SECURITY.md): how to report a vulnerability privately.

---

## Credits

- **Persona packs**: `sekiro` names the roles after characters of
  Sekiro: Shadows Die Twice, a trademark of FromSoftware, Inc. `halo` uses
  the Forerunner monitors and AIs of Halo, a trademark of Microsoft.
  `sao-alicization` uses characters of Sword Art Online: Alicization, a
  work of Reki Kawahara published by KADOKAWA. This project has no
  affiliation with any of them.
- **Commit messages**: [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).
- **Skill layout**: the [Agent Skills specification](https://agentskills.io/specification).
- **FastAPI domain model**: based on *Architecture Patterns with Python* by Harry
  Percival and Bob Gregory, also known as [Cosmic Python](https://www.cosmicpython.com/).

Released under the [MIT License](LICENSE). Made by
[negimatare](https://github.com/negimatare).

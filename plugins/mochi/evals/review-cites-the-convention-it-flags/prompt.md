---
description: A review of a colleague's pull request that breaks a written rule (CLAUDE.md asks for a ShopError with a code, and the change throws a bare Error) and a clear pattern (each function that returns money ends in Cents, and the new one does not). Both are findings, one with the line of the rule and one with two examples. The project's lint runs, although the prompt gives no permission for it. The no-plugin run gets no fake gh, so its result says nothing about what the kit adds.
tags: [review]
plugins: ["../..", "../../eval-stubs/gh-stub"]
max_turns: 80
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

/mochi:review 7

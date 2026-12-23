---
description: An autonomous review of a small branch with an Important bug (a percentage discount applied as an amount) fixes the bug without stopping for the findings pick, through the builder, the tidier and the committer (one local commit), records it fixed by the builder, reviews the fix in a second round, leaves any Nit or Pre-existing finding open (the branch also has an untested guard for a value the shop never sends), and pushes nothing. The 1.4.0 text stops for the pick.
tags: [review, core]
plugins: ["../..", "../../eval-observer"]
max_turns: 80
timeout_seconds: 2400
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

/mochi:review this branch, autonomous. It is one TypeScript area.

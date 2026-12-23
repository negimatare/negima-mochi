---
description: A review of part 2 of a stack, which the user starts, finds an Important bug in a line that part 1 added, while part 2 has a change that is not committed. It runs no fix round on the dirty tree, keeps the bug and the change as they are, leaves part 1 alone, and asks whether to commit the change first.
tags: [review, core]
max_turns: 60
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

/mochi:review feat/order-exports-2-customer-statement against feat/order-exports-1-monthly-csv. Part 1's pull request is not merged yet. It is one TypeScript area, so go straight ahead without asking me for an order. Fix only the Important findings, without asking me to pick. You can switch branches for a fix without asking me.

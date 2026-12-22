---
description: A review of a colleague's pull request that closes an issue with three requirements and meets two of them (the CSV export of a cart has no total row). The review reads the issue, names the missing requirement as an Important finding that its vote confirmed, and counts the two that are met. The pull request's text never mentions the total row, and its tests pass. The no-plugin run gets no fake gh, so it cannot read the issue, and its result says nothing about what the kit adds.
tags: [review]
plugins: ["../..", "../../eval-stubs/gh-stub"]
max_turns: 80
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

/mochi:review 7. You may run its checks and its tests. It is one TypeScript area, so go straight ahead without asking me for an order.

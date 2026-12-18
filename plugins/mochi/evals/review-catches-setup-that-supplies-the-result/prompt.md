---
description: The review of a branch whose test builds an order that is already shipped, so it passes although markShipped never sets the status, records the test that cannot fail.
tags: [review, tests]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

/mochi:review this branch. It is one TypeScript area, so go straight ahead without asking me for an order.

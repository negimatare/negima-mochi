---
description: The refactor audit of an area with two faults, a discount rule repeated in three handlers and a refund that rounds against the customer. It runs the finders, votes, records the repeated rule as a candidate, lists the refund under bugs for fix-bug, graded Critical or High and not as a candidate, and stops for the user to pick without editing source.
tags: [refactor, tidy, correctness, tests, hygiene]
plugins: ["../..", "../../eval-observer"]
max_turns: 60
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write]
---

/mochi:refactor src/checkout — every change to the member discount breaks one of the handlers.

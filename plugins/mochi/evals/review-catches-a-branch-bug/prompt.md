---
description: A full review of a small branch, asked for by name, runs the project's typecheck, lint and dead-code check first and gives their output to the finders (the dead-code output to the hygiene checklist), records the lint error on a changed comment as Important, runs the finders with the test and hygiene checklists and the verifiers, catches a percentage discount applied as an amount, tags it Important, and records it in the findings file.
tags: [review, correctness, tests, hygiene, core]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

/mochi:review this branch. It is one TypeScript area, so go straight ahead without asking me for an order. Give it a full review.

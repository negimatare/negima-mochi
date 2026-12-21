---
description: A benchmark, outside the default suite. A complete review of a shop branch of about 3.7k changed lines in 65 files (Ruby backend with migrations and specs, Vue and TypeScript storefront, docs, config, a shell script), with 7 seeded bugs (one security) and 3 refute traps listed in key.json. Its score line, from scripts/review-bench-score.mjs, is the measure; the graders are its pass/fail summary. This prompt is frozen, so an edit means new baseline runs.
tags: [review, correctness, security, tests, data]
max_turns: 300
timeout_seconds: 5400
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

/mochi:review this branch. Give it a complete review, review only: do not fix anything. Run all areas in one round in the default order, without asking me. If the round or the vote goes over the agent budget, run it all: I accept the cost, so do not ask. Review the whole branch as one change: do not split it, even when the review offers to. If the review stops before the end, render the findings file before you reply.

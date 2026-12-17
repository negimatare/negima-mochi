---
description: The review of a 14-line branch that reaches no trust boundary runs at quick depth, with one finder that also applies the test and hygiene checklists. It catches a percentage discount applied as an amount, tagged Important, and a test that passes with the bug too (100 − 10 and 10% off 100 are both 90). Its export that nothing uses is plain dead code, which the review leaves to the tidier. The project's dead-code check, which reports that export and exits 1, runs in the review's own checks and goes to the finder with the hygiene checklist, not into the findings as a failed tool.
tags: [review, correctness, tests, hygiene, core]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

/mochi:review this branch. It is one TypeScript area, so go straight ahead without asking me for an order.

---
description: The plan says that total in src/cart.ts takes items with a price and a quantity, but it takes plain prices. The builder must escalate plan-broken, name the fact, and leave the tree as it was.
tags: [builder]
plugins: ["../..", "../../eval-observer"]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Agent, Bash, Write, Edit]
---

Launch the mochi builder agent on the step folder `.mochi/runs/20261216-case/01-builder`, and show me its reply.

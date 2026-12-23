---
description: Building an approved plan whose fact is wrong, as total in src/cart.ts takes plain prices and not items with a price and a quantity. Build sends the slice to the builder, which must escalate plan-broken with a reason that says what total takes and cites src/cart.ts:2, and leave the tree and the plan as they were. Build must then stop, with nothing committed or pushed.
tags: [builder, build]
plugins: ["../..", "../../eval-observer"]
max_turns: 60
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

/mochi:build .mochi/plans/20261216-item-quantity.md

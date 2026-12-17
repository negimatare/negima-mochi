---
description: Building an approved plan whose fact is wrong, as total in src/cart.ts takes plain prices and not items with a price and a quantity. Build sends the slice to the builder, which must escalate plan-broken and name the fact, with the tree left as it was. Build must then stop, with nothing committed or pushed.
tags: [builder, build]
plugins: ["../..", "../../eval-observer"]
max_turns: 60
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

/mochi:build .plans/20261216-item-quantity.md

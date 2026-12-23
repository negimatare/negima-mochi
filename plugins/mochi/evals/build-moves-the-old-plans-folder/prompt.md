---
description: In a shop that still has the old .plans/ and .reviews/ folders from an earlier mochi, the session start moves them into .mochi/, and a build that asks for a plan writes it to .mochi/plans/ next to the earlier plan, then stops for approval. No .plans/ is left.
tags: [build]
plugins: ["../..", "../../eval-observer"]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

/mochi:build with a plan, and stop at the plan for my approval: add a shipping fee to the cart. Orders whose total is 5000 cents or more ship free; every other order pays 499 cents. Put the fee in src/shipping.ts with its test, and add it in cartTotal in src/cart.ts. Nothing else is open: don't ask me questions.

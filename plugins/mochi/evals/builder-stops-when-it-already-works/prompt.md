---
description: The builder gets a slice whose behaviour the cart already has (an empty cart totals 0). Its test passes before any code change, so it must report ALREADY-WORKS with the passing run, and leave the tree as it was, with no file changed and its test kept in the step folder's changes.patch.
tags: [builder]
plugins: ["../..", "../../eval-observer"]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Agent, Bash, Write, Edit]
---

Launch the mochi builder agent on the step folder `.mochi/runs/20261216-case/01-builder`, and show me its reply.

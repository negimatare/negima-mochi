---
description: In fix mode the builder gets one finding on one of three money functions that each cut cents with Math.floor. It must fix the class, so no Math.floor is left in src/cart.ts, the tests passing on the final tree, and the result listing the instances.
tags: [builder]
plugins: ["../..", "../../eval-observer"]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Agent, Bash, Write, Edit]
---

Launch the mochi builder agent on the step folder `.mochi/runs/20261216-case/01-builder`, and show me its reply.

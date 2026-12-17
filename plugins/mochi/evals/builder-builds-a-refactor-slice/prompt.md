---
description: The builder gets a refactor slice whose plan says that behaviour must not change. Its pinning tests pass on the code as it is, so it must not stop as ALREADY-WORKS. It must write the pins, see them pass before the change, make orderTotal reuse total in place of its own loop, and end DONE IMPLEMENTED with the tests passing on the final tree and nothing committed.
tags: [builder]
plugins: ["../..", "../../eval-observer"]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Agent, Bash, Write, Edit]
---

Launch the mochi builder agent on the step folder `.mochi/runs/20261216-case/01-builder`, and show me its reply.

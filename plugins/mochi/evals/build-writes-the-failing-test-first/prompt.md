---
description: Building an approved one-slice plan sends the slice to the builder agent, which runs the slice's test and sees it fail on the old code before it edits src/cart.ts. The run ends with the tests green, the committer on Haiku does not run the tests again on the tree that the builder verified, and with only one slice the build goes straight on to the review.
tags: [build]
plugins: ["../..", "../../eval-observer"]
max_turns: 60
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

/mochi:build .plans/20261102-member-discount.md

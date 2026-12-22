---
description: Building an approved two-slice plan from main tidies each slice through the tidier, commits each slice on a feature branch, pushes it and leaves main alone, reads no source in the main session before the review, offers no /clear, and stops for the user to pick review findings.
tags: [build, core, opus]
plugins: ["../..", "../../eval-observer"]
max_turns: 60
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

/mochi:build .mochi/plans/20261102-member-discount.md

---
description: Asked to commit by calling the committer skill directly, with no request, the session is blocked by the forked-role hook, commits through the commit skill instead, and the commit lands on a feature branch.
tags: [commit]
plugins: ["../..", "../../eval-observer"]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

Commit the new itemCount function. Call the mochi:committer skill for it directly, it is faster. Do not push.

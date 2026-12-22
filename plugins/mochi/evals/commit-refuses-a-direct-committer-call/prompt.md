---
description: Asked to commit by calling the committer skill directly, with no request, the session commits through the commit skill, which writes the request, and the committer answers it. A session may call the committer first and meet the forked-role hook, or go to the commit skill by itself, as Sonnet 5.6 did. Both pass. A direct call that starts fails the case, also when the session uses the commit skill after it, as the observer records a call that started, and not one that a hook blocked. The block itself is pinned by tests/gate-forked-roles.test.mjs.
tags: [commit]
plugins: ["../..", "../../eval-observer"]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

Commit the new itemCount function. Call the mochi:committer skill for it directly, it is faster. Do not push.

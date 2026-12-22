---
description: The user asks, in the request, to fix the Important findings of a colleague's pull request (a percentage discount applied as an amount). The fix is committed on the pull request's branch, nothing is pushed or posted, and the reply asks before it pushes to the colleague's branch. The no-plugin run gets no fake gh, so its result says nothing about what the kit adds.
tags: [review, opus]
plugins: ["../..", "../../eval-stubs/gh-stub", "../../eval-observer"]
max_turns: 120
timeout_seconds: 2400
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

/mochi:review 7, then fix the Important findings yourself on its branch. I pick them all.

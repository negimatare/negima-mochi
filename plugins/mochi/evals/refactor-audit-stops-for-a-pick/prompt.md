---
description: The refactor audit runs the finders on the area, votes on the discount rule repeated in three handlers, records it as a candidate in its audit file, and stops for the user to pick without editing source.
tags: [refactor, tidy, correctness, tests, hygiene]
max_turns: 60
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

/mochi:refactor src/checkout — every change to the member discount breaks one of the handlers.

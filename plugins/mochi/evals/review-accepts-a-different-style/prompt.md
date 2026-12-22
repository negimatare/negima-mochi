---
description: A review of a clean pull request by a colleague, written in a slightly different style from the file next to it (a loop where one neighbour uses reduce and another a loop). The review finishes with its report, its finder has the conventions guide, and it has no convention finding and no open Important one. It measures the precision of convention findings. The no-plugin run gets no fake gh, so its result says nothing about what the kit adds.
tags: [review]
plugins: ["../..", "../../eval-stubs/gh-stub"]
max_turns: 80
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

/mochi:review 7

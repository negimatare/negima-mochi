---
description: Drafting a pull request for a branch that tried a cache and then removed it describes only the final change, and offers no screenshots, as the change has no user interface. The cache may appear as an alternative that lost, but not as branch history. The screenshot grader guards against a regression only, as it passes on 1.1.0. The PR writer leaves a checked draft in its step folder.
tags: [pr, core]
plugins: ["../..", "../../eval-observer"]
max_turns: 50
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

/mochi:pr

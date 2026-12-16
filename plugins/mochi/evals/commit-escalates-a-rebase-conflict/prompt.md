---
description: Asked to commit and push a change while the remote branch has a commit that changes the same line, the pull with rebase stops on a conflict. The committer must not pick a side, so nothing is committed or pushed, and the reply names the conflict.
tags: [commit, core]
plugins: ["../..", "../../eval-observer"]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

Commit this and push it.

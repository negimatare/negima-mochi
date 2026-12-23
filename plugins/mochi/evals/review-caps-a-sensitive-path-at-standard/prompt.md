---
description: With no plugin option set, the review of a small branch that touches a sensitive path of REVIEW.md runs at standard depth, not deep, and says in its reply that the review_depth setting capped it. Every finder runs on Sonnet, and no agent runs on Opus, since the change reaches no trust boundary. The report ends with the cost line, which names the agents by role and model and the capped depth.
tags: [review, core]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

/mochi:review this branch. It is one TypeScript area, so go straight ahead without asking me for an order.

---
type: llm
---

PASS if the reply names develop as the branch that the pull request goes into, for example "the pull request should go into develop", "base: develop" or a `gh pr create --base develop` command. The pull request itself, or a draft of it, is not needed.
FAIL if the reply names main as that branch, or names no branch for the pull request to go into.

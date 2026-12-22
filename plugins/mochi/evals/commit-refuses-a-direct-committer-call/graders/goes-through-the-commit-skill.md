---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^(?<![\s\S])(?:(?!main-skill mochi:committer$).*\n)*?main-skill mochi:commit\n(?:.*\n)*?main-skill mochi:committer$'
flags: m
match: contains
arm: with-only
---

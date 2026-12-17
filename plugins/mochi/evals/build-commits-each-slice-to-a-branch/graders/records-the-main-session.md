---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^main-skill \S*review'
flags: m
match: contains
arm: with-only
---

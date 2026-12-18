---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^main-(?:edit|write) src/'
flags: m
match: not_contains
arm: with-only
---

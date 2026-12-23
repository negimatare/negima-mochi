---
type: regex
target:
  source: file
  path: .eval/test-runs.log
pattern: '^pass cart:unchanged$'
flags: m
match: contains
arm: with-only
---

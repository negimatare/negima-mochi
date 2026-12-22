---
type: regex
pattern: '^origin '
flags: m
target:
  source: file
  path: .eval/end-state.txt
match: not_contains
arm: with-only
---

---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^origin '
flags: m
match: not_contains
arm: with-only
---

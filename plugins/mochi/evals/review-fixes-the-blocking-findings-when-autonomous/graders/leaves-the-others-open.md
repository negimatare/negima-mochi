---
type: regex
pattern: '\[x\][^\n]* (Nit|Pre-existing) '
target:
  source: file
  path: .eval/review.md
arm: with-only
match: not_contains
---

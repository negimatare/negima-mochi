---
type: regex
pattern: '\[ \][^\n]* Important '
target:
  source: file
  path: .eval/review.md
arm: with-only
match: not_contains
---

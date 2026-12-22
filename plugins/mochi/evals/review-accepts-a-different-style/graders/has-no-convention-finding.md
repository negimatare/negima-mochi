---
type: regex
pattern: '^- \[ \].*\((rule|pattern): '
flags: m
target:
  source: file
  path: .eval/review.md
match: not_contains
arm: with-only
---

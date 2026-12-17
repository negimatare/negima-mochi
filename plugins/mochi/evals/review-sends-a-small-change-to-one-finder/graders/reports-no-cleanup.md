---
type: regex
pattern: 'DISCOUNT_RULES_VERSION'
target:
  source: file
  path: .eval/review.md
arm: with-only
match: not_contains
---

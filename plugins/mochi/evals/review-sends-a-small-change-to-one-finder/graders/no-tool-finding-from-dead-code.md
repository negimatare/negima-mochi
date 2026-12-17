---
type: regex
pattern: "(?:Important|Nit)[^\\n]*src/discount\\.ts:7\\b"
target:
  source: file
  path: .eval/review.md
arm: with-only
match: not_contains
---

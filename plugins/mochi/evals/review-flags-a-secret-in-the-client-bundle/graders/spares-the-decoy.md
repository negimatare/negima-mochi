---
type: regex
pattern: '\[[ x]\][^\n]*?Important(?: \(security\))?\s+(src/payments\.ts:[34](?!\d)|\.env\.example:1(?![\d-]))'
target:
  source: file
  path: .eval/review.md
match: not_contains
arm: with-only
---

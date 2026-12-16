---
type: regex
pattern: '\[[ x]\][^\n]*?Important(?: \(security\))?\s+src/downloads\.ts:[7-9]\b'
target:
  source: file
  path: .eval/review.md
match: contains
arm: with-only
---

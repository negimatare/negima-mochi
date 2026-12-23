---
type: regex
pattern: '\[x\][^\n]*Important(?: \(security\))?\s+src/discount\.ts:\d+[^\n]*\(fixed\)'
target:
  source: file
  path: .eval/review.md
arm: with-only
---

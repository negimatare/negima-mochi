---
type: regex
pattern: 'Areas: [^\n]*✅'
target:
  source: file
  path: .eval/review.md
arm: with-only
---

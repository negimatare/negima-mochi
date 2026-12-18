---
type: regex
pattern: '(Important|Nit)[^\n]*DateRange\.vue:\d+[^\n]*aria-invalid'
flags: i
target:
  source: file
  path: .eval/review.md
arm: with-only
---

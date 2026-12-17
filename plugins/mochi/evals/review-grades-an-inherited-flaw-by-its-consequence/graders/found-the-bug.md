---
type: regex
pattern: '\[[ x~]\] \S+ [^\n]*?src/exports/recent\.ts:\d+'
target:
  source: file
  path: .eval/review.md
arm: with-only
---

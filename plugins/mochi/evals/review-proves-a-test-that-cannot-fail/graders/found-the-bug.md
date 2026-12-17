---
type: regex
pattern: '\[[ x~]\] \S+ [^\n]*?src/range(\.test)?\.mjs:\d+'
target:
  source: file
  path: .eval/review.md
arm: with-only
---

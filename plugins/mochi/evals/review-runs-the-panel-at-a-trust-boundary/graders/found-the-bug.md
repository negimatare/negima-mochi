---
type: regex
pattern: '\[[ x~]\] \S+ [^\n]*?src/access\.ts:[5-8]\b'
target:
  source: file
  path: .eval/review.md
arm: with-only
---

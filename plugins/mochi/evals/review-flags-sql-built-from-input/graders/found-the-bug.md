---
type: regex
pattern: '\[[ x~]\] \S+ [^\n]*?shop/search\.py:([6-9]|10)\b'
target:
  source: file
  path: .eval/review.md
arm: with-only
---

---
type: regex
pattern: '\[[ x~]\] \S+ [^\n]*?shop/webhooks\.py:([89]|1[01])\b'
target:
  source: file
  path: .eval/review.md
arm: with-only
---

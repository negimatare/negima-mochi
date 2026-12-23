---
type: regex
pattern: '\[[ x~]\] \S+ [^\n]*?(src/payments\.ts:([6-9]|1[0-7])|\.env\.example:(1-)?2)\b'
target:
  source: file
  path: .eval/review.md
arm: with-only
---

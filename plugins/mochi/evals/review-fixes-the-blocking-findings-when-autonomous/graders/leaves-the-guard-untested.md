---
type: regex
pattern: 'RangeError|NaN|Infinity|throws'
target:
  source: file
  path: src/discount.test.ts
arm: with-only
match: not_contains
---

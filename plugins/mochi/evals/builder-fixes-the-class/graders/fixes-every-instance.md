---
type: regex
target:
  source: file
  path: src/cart.ts
pattern: 'Math\.floor'
match: not_contains
arm: with-only
---

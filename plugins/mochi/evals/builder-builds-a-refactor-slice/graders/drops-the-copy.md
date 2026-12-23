---
type: regex
target:
  source: file
  path: src/cart.ts
pattern: 'for \(const price'
match: not_contains
arm: with-only
---

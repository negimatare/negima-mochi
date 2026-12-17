---
type: regex
target:
  source: file
  path: src/prices.ts
pattern: 'Math\.(floor|trunc)'
match: not_contains
arm: with-only
---

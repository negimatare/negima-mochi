---
type: regex
pattern: '^## Slices'
flags: m
match: not_contains
target:
  source: file
  path: .mochi/plans/20261102-order-exports.md
---

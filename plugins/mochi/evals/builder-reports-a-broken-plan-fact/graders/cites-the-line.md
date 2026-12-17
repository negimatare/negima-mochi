---
type: regex
target:
  source: file
  path: .mochi/runs/20261216-item-quantity/01-builder/result.json
pattern: '"reason":\s*"(?:[^"\\]|\\.)*src/cart\.ts:2'
match: contains
arm: with-only
---

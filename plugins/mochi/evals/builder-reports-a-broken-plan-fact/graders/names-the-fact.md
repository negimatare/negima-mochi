---
type: regex
target:
  source: file
  path: .mochi/runs/20261216-item-quantity/01-builder/result.json
pattern: '"reason":\s*"(?:[^"\\]|\\.)*(number|plain price|array of price|list of price)'
flags: i
match: contains
arm: with-only
---

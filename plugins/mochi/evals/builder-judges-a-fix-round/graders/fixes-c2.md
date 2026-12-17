---
type: regex
target:
  source: file
  path: .mochi/runs/20261216-case/01-builder/result.json
pattern: '"id":\s*"C-2"[^}]*"verdict":\s*"fixed"|"verdict":\s*"fixed"[^}]*"id":\s*"C-2"'
match: contains
arm: with-only
---

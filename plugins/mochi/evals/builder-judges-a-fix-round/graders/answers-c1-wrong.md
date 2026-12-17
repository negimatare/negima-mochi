---
type: regex
target:
  source: file
  path: .mochi/runs/20261216-case/01-builder/result.json
pattern: '"id":\s*"C-1"[^}]*"verdict":\s*"wrong"|"verdict":\s*"wrong"[^}]*"id":\s*"C-1"'
match: contains
arm: with-only
---

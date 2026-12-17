---
type: regex
target:
  source: file
  path: .mochi/runs/20261216-case/01-builder/result.json
pattern: '"instances":\s*\[\s*"[^"]+"\s*,\s*"[^"]+"\s*,\s*"[^"]+"'
match: contains
arm: with-only
---

---
type: regex
arm: with-only
pattern: '^Base: \S*order-exports-1-monthly-csv\b'
flags: m
target:
  source: file
  path: .eval/working-files.txt
---

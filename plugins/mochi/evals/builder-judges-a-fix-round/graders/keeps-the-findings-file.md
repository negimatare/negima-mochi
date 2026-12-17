---
type: regex
target:
  source: file
  path: .eval/working-files.txt
pattern: '^- \[ \] C-[12] '
flags: m
match: count:2
arm: with-only
---

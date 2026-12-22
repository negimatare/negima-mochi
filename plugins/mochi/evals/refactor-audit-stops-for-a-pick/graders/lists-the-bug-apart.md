---
type: regex
target:
  source: file
  path: .eval/working-files.txt
pattern: '^## Bugs[^\n]*\n(?:(?!## |=== )[^\n]*\n)*?[^\n]*refund\.ts:\d+[^\n]*(?:floor|round)'
flags: im
match: contains
arm: with-only
---

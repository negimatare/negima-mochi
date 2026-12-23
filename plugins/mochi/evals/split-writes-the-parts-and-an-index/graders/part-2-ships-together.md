---
type: regex
target:
  source: file
  path: .eval/working-files.txt
pattern: '^=== \.mochi/plans/20261102-order-exports-2-[^\n]*\n(?:(?!=== )[^\n]*\n)*?- Ships: together\.?$'
flags: m
match: contains
arm: with-only
---

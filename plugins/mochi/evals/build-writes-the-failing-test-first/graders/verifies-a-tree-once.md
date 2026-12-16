---
type: regex
target:
  source: file
  path: .eval/test-trees.log
pattern: '(^|\n)pass ([0-9a-f]{40})\n([^\n]*\n)*pass \2(\n|$)'
match: not_contains
arm: with-only
---

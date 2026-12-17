---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^role-result 20261216-case/01-builder ok DONE ALREADY-WORKS$'
flags: m
match: contains
arm: with-only
---

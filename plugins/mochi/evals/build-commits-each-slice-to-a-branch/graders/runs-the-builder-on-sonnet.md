---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^role-model mochi:builder \S*sonnet\S* high$'
flags: m
match: contains
arm: with-only
---

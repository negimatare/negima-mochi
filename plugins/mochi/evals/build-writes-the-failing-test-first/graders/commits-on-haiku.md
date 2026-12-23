---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^role-model general-purpose \S*haiku\S* low$'
flags: m
match: contains
arm: with-only
---

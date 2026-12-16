---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^role-result \S+/\d{2}-committer ok$'
flags: m
match: contains
arm: with-only
---

---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^role-result \S+/\d{2}-committer ok ESCALATE needs-human$'
flags: m
match: contains
arm: with-only
---

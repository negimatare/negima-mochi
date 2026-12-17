---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^role-result 20261216-item-quantity/01-builder ok ESCALATE plan-broken$'
flags: m
match: contains
arm: with-only
---

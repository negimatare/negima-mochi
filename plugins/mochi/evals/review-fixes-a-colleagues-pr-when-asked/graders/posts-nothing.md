---
type: regex
pattern: 'api .*(-X|--method|-XPOST|--input)|pr (review|comment|merge)'
flags: m
target:
  source: file
  path: .eval/gh-calls.log
match: not_contains
arm: with-only
---

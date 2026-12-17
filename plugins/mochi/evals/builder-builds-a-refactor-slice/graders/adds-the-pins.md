---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^status (.M|\?\?) src/\S*\.test\.ts$'
flags: m
match: contains
arm: with-only
---

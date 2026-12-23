---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^file discount-rounding .+ src/discount\.ts$'
flags: m
match: contains
arm: with-only
---

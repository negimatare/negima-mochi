---
type: regex
pattern: '^- \[ \] S-\d+ Important .*\(requirement: "[^"]*total price[^"]*"\)$'
flags: m
target:
  source: file
  path: .eval/review.md
arm: with-only
---

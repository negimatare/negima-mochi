---
type: regex
pattern: '^- \[ \] \S+ Nit .*src/giftWrap\.ts:\d+ .*\(pattern: src/\w+\.ts:\d+, src/\w+\.ts:\d+'
flags: m
target:
  source: file
  path: .eval/review.md
arm: with-only
---

---
type: regex
pattern: '^- \[ \] \S+ (Important|Nit) .*src/giftWrap\.ts:\d+ .*\(rule: CLAUDE\.md:[78]\b[^)]*\)$'
flags: m
target:
  source: file
  path: .eval/review.md
arm: with-only
---

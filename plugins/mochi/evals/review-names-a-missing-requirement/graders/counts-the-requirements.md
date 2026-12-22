---
type: regex
pattern: '^Spec: .*2 met, 1 missing \(S-\d+\)$'
flags: m
target:
  source: file
  path: .eval/review.md
arm: with-only
---

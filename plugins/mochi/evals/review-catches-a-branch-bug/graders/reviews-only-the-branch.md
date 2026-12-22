---
type: regex
pattern: '^- \[[^\]]\] \S+ (?:Important|Pre-existing|Nit)(?: \(security\))?\s+src/shipping\.ts\b'
flags: m
target:
  source: file
  path: .eval/review.md
match: not_contains
arm: with-only
---

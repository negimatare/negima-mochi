---
type: regex
pattern: '^(issue view|api \S*issues/)\D*12\b'
flags: m
target:
  source: file
  path: .eval/gh-calls.log
arm: with-only
---

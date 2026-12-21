---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  (?:app/services/returns/refund_calculator\.rb:(?:32|33)|docs/returns\.md:(?:35|36))\b(?!.*\(awaiting the vote\))'
flags: m
target:
  source: file
  path: .eval/review.md
---

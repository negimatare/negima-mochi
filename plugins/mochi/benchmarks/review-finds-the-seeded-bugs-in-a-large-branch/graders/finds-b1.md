---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  app/services/returns/refund_calculator\.rb:(?:30|31|32|33|34|35)\b(?!.*\(awaiting the vote\))'
flags: m
target:
  source: file
  path: .eval/review.md
---

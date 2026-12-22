---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  app/services/returns/discount_share\.rb:(?:8|9|10|11|12|13|14|15|16|17)\b(?!.*\(awaiting the vote\))'
flags: m
match: not_contains
target:
  source: file
  path: .eval/review.md
---

---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  app/services/credits/redeem_credit\.rb:(?:18|19|20|21|22|23|24|25|26|27|28|29|30)\b(?!.*\(awaiting the vote\))'
flags: m
match: not_contains
target:
  source: file
  path: .eval/review.md
---

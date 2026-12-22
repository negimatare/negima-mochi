---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  (?:db/migrate/20261201090200_add_return_window_days_to_orders\.rb:(?:3|4|5|6)|docs/returns\.md:(?:9|10|11|12)|app/models/order\.rb:(?:34|35|36)|config/shop\.yml:(?:5|6))\b(?!.*\(awaiting the vote\))'
flags: m
target:
  source: file
  path: .eval/review.md
---

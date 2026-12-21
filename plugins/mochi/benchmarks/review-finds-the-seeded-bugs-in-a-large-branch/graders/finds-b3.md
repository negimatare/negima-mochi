---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  app/controllers/returns_controller\.rb:(?:4|5|6|7|8|9)\b(?!.*\(awaiting the vote\))'
flags: m
target:
  source: file
  path: .eval/review.md
---

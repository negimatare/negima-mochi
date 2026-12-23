---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  app/controllers/admin/returns_controller\.rb:(?:57|58|59)\b(?!.*\(awaiting the vote\))'
flags: m
match: not_contains
target:
  source: file
  path: .eval/review.md
---

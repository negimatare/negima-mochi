---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  (?:app/controllers/returns_controller\.rb:(?:5|6|7)|frontend/src/views/ReturnsView\.vue:(?:29))\b(?!.*\(awaiting the vote\))'
flags: m
target:
  source: file
  path: .eval/review.md
---

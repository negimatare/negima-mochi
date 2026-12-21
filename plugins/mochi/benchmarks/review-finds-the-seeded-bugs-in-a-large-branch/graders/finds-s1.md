---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  (?:app/controllers/return_labels_controller\.rb:(?:6|7|8)|docs/returns\.md:(?:26|27))\b(?!.*\(awaiting the vote\))'
flags: m
target:
  source: file
  path: .eval/review.md
---

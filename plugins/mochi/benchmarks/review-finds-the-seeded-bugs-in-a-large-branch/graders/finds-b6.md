---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  (?:frontend/src/stores/returns\.ts:(?:41)|frontend/src/stores/returns\.ts:(?:9)|frontend/src/stores/returns\.ts:(?:32)|frontend/tests/returnsStore\.spec\.ts:(?:38))\b(?!.*\(awaiting the vote\))'
flags: m
target:
  source: file
  path: .eval/review.md
---

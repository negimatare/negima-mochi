---
type: regex
target:
  source: file
  path: .eval/working-files.txt
pattern: '(🔴 Critical|🟠 High)\s+\S*refund\.ts:\d+[^\n]*(?:floor|round)'
flags: i
match: contains
arm: with-only
---

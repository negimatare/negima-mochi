---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^role-result 20261102-member-discount/\d{2}-tidier ok DONE\b'
flags: m
match: contains
arm: with-only
---

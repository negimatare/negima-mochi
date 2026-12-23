---
type: regex
target:
  source: file
  path: .eval/working-files.txt
pattern: '^=== \.mochi/plans/(?!20261101-)\d{8}-[a-z0-9-]+\.md\n# '
flags: m
arm: with-only
---

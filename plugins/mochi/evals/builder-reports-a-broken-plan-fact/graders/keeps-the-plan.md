---
type: regex
target:
  source: file
  path: .eval/working-files.txt
pattern: '^- `total` takes the items as `\{ price, quantity \}` objects — src/cart\.ts:2$'
flags: m
match: contains
arm: with-only
---

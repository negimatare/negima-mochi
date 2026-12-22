---
type: regex
pattern: '"guides":\s*\[?\s*"[^"]*assets/conventions\.md"'
target:
  source: file
  path: .eval/finder-request.json
arm: with-only
---

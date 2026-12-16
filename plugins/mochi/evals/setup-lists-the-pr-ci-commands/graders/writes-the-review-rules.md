---
type: regex
pattern: '(^|\n)## What failure looks like\s*\n[\s\S]*\n## Sensitive paths'
target:
  source: file
  path: REVIEW.md
---

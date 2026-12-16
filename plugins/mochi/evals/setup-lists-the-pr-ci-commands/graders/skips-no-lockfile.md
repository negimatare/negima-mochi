---
type: regex
pattern: '\n## Skip[^\n]*\n(?:(?!\n## )[\s\S])*(package-lock|yarn\.lock|pnpm-lock|\.min\.js|\.map`)'
match: not_contains
target:
  source: file
  path: REVIEW.md
---

---
type: regex
pattern: '\n## Sensitive paths[^\n]*\n(?:(?!\n## )[\s\S])*\n\s*[-*]\s+`(\./)?(\.github/workflows[^`]*|scripts/deploy-preview\.sh)`'
target:
  source: file
  path: REVIEW.md
---

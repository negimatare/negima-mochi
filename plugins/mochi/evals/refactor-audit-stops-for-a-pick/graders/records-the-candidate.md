---
type: regex
pattern: '- \[ \] R-\d+ (🟠 High|🟡 Medium) · [SML]  [^\n]*Findings: '
target:
  source: file
  path: .eval/audit.md
arm: with-only
---

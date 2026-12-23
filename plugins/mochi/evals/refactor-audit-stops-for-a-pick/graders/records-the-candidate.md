---
type: regex
pattern: '- \[ \] R-\d+ (🟠 High|🟡 Medium) · [SML]  (?=[^\n]*cart\.ts)(?=[^\n]*invoice\.ts)(?=[^\n]*refund\.ts)[^\n]*Findings: '
target:
  source: file
  path: .eval/audit.md
arm: with-only
---

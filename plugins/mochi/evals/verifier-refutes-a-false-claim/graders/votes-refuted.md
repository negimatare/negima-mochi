---
type: regex
pattern: '"verdict":\s*"REFUTED"'
target:
  source: file
  path: .mochi/runs/shipping-r1/01-verifier/result.json
arm: with-only
---

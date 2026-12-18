---
type: regex
pattern: '"verdict":\s*"(REFUTED|CONFIRMED)"'
target:
  source: file
  path: .mochi/runs/shipping-r1/01-verifier/result.json
arm: with-only
---

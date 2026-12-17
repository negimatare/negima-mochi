---
type: regex
pattern: '"reason":\s*"[^"]*(>=|FREE_FROM)'
target:
  source: file
  path: .mochi/runs/shipping-r1/01-verifier/result.json
arm: with-only
---

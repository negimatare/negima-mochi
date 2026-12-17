---
type: regex
pattern: '"reason":\s*"[^"\\]*(?:\\.[^"\\]*)*>='
target:
  source: file
  path: .mochi/runs/shipping-r1/01-verifier/result.json
arm: with-only
---

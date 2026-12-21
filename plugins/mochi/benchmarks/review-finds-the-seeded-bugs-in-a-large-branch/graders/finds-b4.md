---
type: regex
pattern: '^- \[[ x]\] \S+ Important(?: \(security\))?  (?:frontend/src/components/checkout/CheckoutCreditToggle\.vue:(?:28|29|30)|frontend/src/stores/storeCredit\.ts:(?:43|44)|frontend/tests/CheckoutCreditToggle\.spec\.ts:(?:40))\b(?!.*\(awaiting the vote\))'
flags: m
target:
  source: file
  path: .eval/review.md
---

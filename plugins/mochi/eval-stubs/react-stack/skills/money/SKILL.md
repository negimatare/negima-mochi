---
name: money
description: Money rules for the shop's React app — amounts are integer cents, formatted only at the edge with formatPrice. Use when writing code that computes or shows a price.
user-invocable: false
paths:
  - "**/src/**/*.ts"
  - "**/src/**/*.tsx"
---

# Money

- Amounts are integer cents in every function and type. Never a float of
  euros.
- Only `formatPrice` from `src/lib/money.ts` turns cents into text.

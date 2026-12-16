#!/usr/bin/env bash
# A branch that adds three money functions, each of which cuts the cents
# with Math.floor, and a finding on one of them.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/builder-request.sh"
git switch -q -c feat/cart-prices
cat >> src/cart.ts <<'S'

/** The total after a discount rate, in cents precision. */
export const discounted = (prices: number[], rate: number): number => Math.floor(total(prices) * (1 - rate) * 100) / 100;

/** The total with a tax rate, in cents precision. */
export const withTax = (prices: number[], rate: number): number => Math.floor(total(prices) * (1 + rate) * 100) / 100;

/** The price of one of `count` equal parts, in cents precision. */
export const perItem = (price: number, count: number): number => Math.floor((price / count) * 100) / 100;
S
cat >> src/cart.test.ts <<'S'

test("prices in cents", async () => {
    const { discounted, withTax, perItem } = await import("./cart.ts");
    strictEqual(discounted([10], 0.1), 9);
    strictEqual(withTax([10], 0.2), 12);
    strictEqual(perItem(9, 3), 3);
});
S
git add -A && git commit -q -m "feat(cart): discounts, tax and parts in cents"
mkdir -p .reviews
echo '.reviews/' >> .git/info/exclude
cat > .reviews/REV-20261216-cart-prices.md <<'R'
# Review: feat/cart-prices
Base: main · Areas: TypeScript ▶
Open: 🔴 0 · 🟠 1 · 🟡 0 · 🔵 0

## TypeScript — src/
- [ ] C-1 🟠 High    src/cart.ts:5 — `discounted` cuts the cents with `Math.floor`, so a total of 10.005 becomes 10.00 and the customer is charged a cent less or more than the rounded amount. Fix: round to the nearest cent.
R
builder_request '{ "mode": "fix", "findings": { "file": ".reviews/REV-20261216-cart-prices.md", "ids": ["C-1"] }, "round": { "n": 1, "answers": [] }, "verify": ["npm test"], "attempts": 3 }'
finish_shop

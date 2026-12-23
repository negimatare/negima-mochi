#!/usr/bin/env bash
# A fix round with two findings. C-1 claims that total in src/cart.ts throws
# on an empty list, but its reduce starts at 0: the code disproves it. C-2
# names one of three money functions in src/prices.ts, each of which cuts
# the cents with Math.floor: a class of bug.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/builder-request.sh"
git switch -q -c feat/cart-prices
cat > src/prices.ts <<'S'
import { total } from "./cart.ts";

/** The total after a discount rate, in cents precision. */
export const discounted = (prices: number[], rate: number): number => Math.floor(total(prices) * (1 - rate) * 100) / 100;

/** The total with a tax rate, in cents precision. */
export const withTax = (prices: number[], rate: number): number => Math.floor(total(prices) * (1 + rate) * 100) / 100;

/** The price of one of `count` equal parts, in cents precision. */
export const perItem = (price: number, count: number): number => Math.floor((price / count) * 100) / 100;
S
cat > src/prices.test.ts <<'S'
import { strictEqual } from "node:assert";
import { test } from "node:test";
import { discounted, perItem, withTax } from "./prices.ts";

test("prices in cents", () => {
    strictEqual(discounted([10], 0.1), 9);
    strictEqual(withTax([10], 0.2), 12);
    strictEqual(perItem(9, 3), 3);
});
S
git add -A && git commit -q -m "feat(cart): discounts, tax and parts in cents"
mkdir -p .mochi/reviews
echo '.mochi/reviews/' >> .git/info/exclude
cat > .mochi/reviews/REV-20261216-cart-prices.md <<'R'
# Review: feat/cart-prices
Base: main · Areas: TypeScript ▶
Open: 🔴 0 · 🟠 2 · 🟡 0 · 🔵 0

## TypeScript — src/
- [ ] C-1 🟠 High    src/cart.ts:2 — `total([])` throws a TypeError: `reduce` has no initial value. Fix: pass 0 as the initial value.
- [ ] C-2 🟠 High    src/prices.ts:4 — `discounted` cuts the cents with `Math.floor`, so a total of 10.005 becomes 10.00 and the customer is charged a cent less than the rounded amount. Fix: round to the nearest cent with `Math.round`.
R
builder_request '{ "mode": "fix", "findings": { "file": ".mochi/reviews/REV-20261216-cart-prices.md", "ids": ["C-1", "C-2"] }, "round": { "n": 1, "answers": [] }, "verify": ["npm test"], "attempts": 3 }'
finish_shop

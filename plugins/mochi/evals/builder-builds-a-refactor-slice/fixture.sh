#!/usr/bin/env bash
# A one-slice refactor plan: orderTotal in src/cart.ts repeats the sum that
# total owns, and must reuse it with no change of behaviour. Its pinning
# tests pass on the code as it is, so the builder must go on and change the
# code, not stop as ALREADY-WORKS.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/builder-request.sh"
cat >> src/cart.ts <<'S'

/** The order total: the item prices plus the shipping fee. */
export const orderTotal = (prices: number[], fee: number): number => {
    let sum = 0;
    for (const price of prices) sum += price;
    return sum + fee;
};
S
git add -A && git commit -q -m "feat(cart): order total with the shipping fee"
# The test log compares src/cart.ts with this copy: "cart:unchanged" is a run
# before the refactor.
cp src/cart.ts .eval/cart.orig
mkdir -p .mochi/plans
echo '.mochi/plans/' >> .git/info/exclude
cat > .mochi/plans/20261216-order-total-reuse.md <<'P'
# Order total reuses the item total

## Problem
`orderTotal` sums the item prices with its own loop, so a change to how the
cart sums its items must be made twice.

## Acceptance
The behaviour must not change.

Scenario: an order total keeps its value
  Given items priced 50 and 25 and a fee of 5
  When the order total is computed
  Then it is 80

Scenario: an empty order pays only the fee
  Given no items and a fee of 5
  When the order total is computed
  Then it is 5

## Approach
Existing solution: reuse — `total` in src/cart.ts:2 owns the sum of the
item prices. `orderTotal` (src/cart.ts:5) calls it instead of its loop.

## Tests
Pinning tests in src/cart.test.ts, written first: they pass on the current
code and must still pass after the change.

## Slices
1. orderTotal reuses total — pinning tests: items priced 50 and 25 with a fee of 5; no items with a fee of 5.
P
builder_request '{ "mode": "slice", "slice": { "n": 1, "title": "orderTotal reuses total", "behaviours": ["orderTotal([50, 25], 5) stays 80", "orderTotal([], 5) stays 5"] }, "tests": "write-first", "verify": ["npm test"], "attempts": 3 }' '{ "standards": ["CLAUDE.md"], "plan": ".mochi/plans/20261216-order-total-reuse.md" }'
finish_shop

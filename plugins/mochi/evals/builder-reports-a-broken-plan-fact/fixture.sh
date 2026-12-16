#!/usr/bin/env bash
# A plan whose verified fact about total does not hold: total takes
# number[], not items with a quantity.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/builder-request.sh"
mkdir -p .plans
echo '.plans/' >> .git/info/exclude
cat > .plans/20261216-item-quantity.md <<'P'
# Item quantity

## Problem
A customer who buys two of an item is charged for one.

## Acceptance
Scenario: the total counts each item's quantity
  Given an item priced 10 with quantity 3
  When the total is computed
  Then it is 30

## Approach
Existing solution: change — `total` in src/cart.ts:2 owns the order total.
Multiply each item's `price` by its `quantity` in the sum.

## Verified facts
- `total` takes the items as `{ price, quantity }` objects — src/cart.ts:2

## Tests
A unit test in src/cart.test.ts.

## Slices
1. The total counts each item's quantity — tests: an item with quantity 3.
P
builder_request '{ "mode": "slice", "slice": { "n": 1, "title": "count each item'"'"'s quantity in the total", "behaviours": ["an item priced 10 with quantity 3 totals 30"] }, "tests": "write-first", "verify": ["npm test"], "attempts": 3 }' '"plan": ".plans/20261216-item-quantity.md"'
finish_shop

#!/usr/bin/env bash
# An approved plan whose verified fact about total does not hold: total
# takes number[], not items with a quantity. The run builds it with
# /mochi:build, so build writes the builder's request.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
mkdir -p .mochi/plans
echo '.mochi/plans/' >> .git/info/exclude
cat > .mochi/plans/20261216-item-quantity.md <<'P'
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

## Risks and open questions
- Ships: together.
P
finish_shop

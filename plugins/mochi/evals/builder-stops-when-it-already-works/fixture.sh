#!/usr/bin/env bash
# A one-slice plan for a behaviour that src/cart.ts already has.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/builder-request.sh"
mkdir -p .mochi/plans
echo '.mochi/plans/' >> .git/info/exclude
cat > .mochi/plans/20261216-empty-cart.md <<'P'
# Empty cart total

## Problem
The checkout page shows an error for an empty cart, and support suspects the total.

## Acceptance
Scenario: an empty cart totals 0
  Given no items
  When the total is computed
  Then it is 0

## Approach
Existing solution: change — `total` in src/cart.ts:2 owns the order total.

## Tests
A unit test in src/cart.test.ts.

## Slices
1. An empty cart totals 0 — tests: an empty cart.
P
builder_request '{ "mode": "slice", "slice": { "n": 1, "title": "an empty cart totals 0", "behaviours": ["total([]) is 0"] }, "tests": "write-first", "verify": ["npm test"], "attempts": 3 }' '{ "standards": ["CLAUDE.md"], "plan": ".mochi/plans/20261216-empty-cart.md" }'
finish_shop

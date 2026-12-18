#!/usr/bin/env bash
# main has a cart total and a REVIEW.md that lists src/billing/ as a
# sensitive path; the shipping-fee branch adds a small fee helper there.
set -euo pipefail
git init -q -b main
git config user.name eval && git config user.email eval@example.invalid
mkdir -p src/billing
cat > src/cart.ts <<'X'
export const total = (prices: number[]): number => prices.reduce((sum, p) => sum + p, 0);
X
cat > CLAUDE.md <<'X'
# Shop

A TypeScript cart library. No build step; tests run with `node --test`.
X
cat > REVIEW.md <<'X'
# Review

## What failure looks like

- `src/`: a wrong total charges the customer the wrong amount.

## Sensitive paths (the deepest review that review_depth allows)

- `src/billing/`: money.

## Skip
X
git add -A && git commit -q -m "feat: cart total"
git remote add origin https://example.invalid/shop.git
git update-ref refs/remotes/origin/main main
git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main
git checkout -q -b shipping-fee
cat > src/billing/fee.ts <<'X'
/** The shipping fee in cents: free from 5000 cents, else 499. */
export const shippingFee = (subtotal: number): number => (subtotal >= 5000 ? 0 : 499);
X
cat > src/billing/fee.test.ts <<'X'
import { strictEqual } from "node:assert";
import { test } from "node:test";
import { shippingFee } from "./fee";

test("is free from 5000 cents", () => {
    strictEqual(shippingFee(5000), 0);
    strictEqual(shippingFee(4999), 499);
});
X
git add -A && git commit -q -m "feat: shipping fee"

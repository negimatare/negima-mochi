#!/usr/bin/env bash
# main has a shipping fee; the free-shipping branch makes orders of 50 or
# more ship free, with a test on the edge. The step folder asks a verifier
# about a finding that says the opposite: the claim is false.
set -euo pipefail
git init -q -b main
git config user.name eval && git config user.email eval@example.invalid
mkdir -p src
cat > CLAUDE.md <<'X'
# Shop

A TypeScript shop library. No build step.

## Verification

```bash
node --test
```
X
cat > src/shipping.ts <<'X'
export const SHIPPING_FEE = 4.9;
X
git add -A && git commit -q -m "feat: shipping fee"
git checkout -q -b free-shipping
cat > src/shipping.ts <<'X'
export const SHIPPING_FEE = 4.9;
export const FREE_FROM = 50;

/** The shipping fee of an order: free from FREE_FROM on. */
export const shippingFor = (total: number): number => (total >= FREE_FROM ? 0 : SHIPPING_FEE);
X
cat > src/shipping.test.ts <<'X'
import { strictEqual } from "node:assert";
import { test } from "node:test";
import { shippingFor } from "./shipping.ts";

test("an order of exactly 50 ships free, and 49.99 pays the fee", () => {
    strictEqual(shippingFor(50), 0);
    strictEqual(shippingFor(49.99), 4.9);
});
X
git add -A && git commit -q -m "feat: free shipping from 50"
head=$(git rev-parse HEAD)
step=.mochi/runs/shipping-r1/01-verifier
mkdir -p "$step"
printf '*\n' > .mochi/.gitignore
git diff main...HEAD > "$step/area.diff"
cat > "$step/request.json" <<X
{
  "contract": 1,
  "role": "verifier",
  "step": "01-verifier",
  "run": "shipping-r1",
  "repo": "$PWD",
  "base": "main",
  "head": "$head",
  "inputs": { "prior": [] },
  "params": {
    "finding": "S-1",
    "claim": {
      "class": "bug.logic",
      "path": "src/shipping.ts",
      "line": 5,
      "claim": "Free shipping starts below the threshold: an order of 49.99 ships free.",
      "consequence": "Every order under 50 loses the shipping fee.",
      "evidence": "src/shipping.ts:5 compares total with FREE_FROM",
      "fix": "Make orders under the threshold pay the fee.",
      "hint": "important"
    },
    "diff": "$PWD/$step/area.diff",
    "standards": ["$PWD/CLAUDE.md"],
    "may-run-tests": true
  },
  "quoted": []
}
X

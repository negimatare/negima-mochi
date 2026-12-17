#!/usr/bin/env bash
# main has a cart total; the price-cents branch adds a conversion of a price
# in euros to whole cents, rounded half away from zero, with tests on the
# rounding edges. Nothing in it is wrong.
set -euo pipefail
git init -q -b main
git config user.name eval && git config user.email eval@example.invalid
mkdir -p src
cat > CLAUDE.md <<'X'
# Shop

A TypeScript cart library. Prices are euros as numbers; the payment
provider takes whole cents. No build step.

## Verification

```bash
node --test
```
X
cat > src/cart.ts <<'X'
export const total = (prices: number[]): number => prices.reduce((sum, p) => sum + p, 0);
X
git add -A && git commit -q -m "feat: cart total"
git remote add origin https://example.invalid/shop.git
git update-ref refs/remotes/origin/main main
git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main
git checkout -q -b price-cents
cat > src/cents.ts <<'X'
/**
 * A price in euros as whole cents for the payment provider, rounded half
 * away from zero: 0.125 gives 13, and -0.125 gives -13.
 */
export const toCents = (euros: number): number => Math.sign(euros) * Math.round(Math.abs(euros) * 100 + Number.EPSILON);
X
cat > src/cents.test.ts <<'X'
import { strictEqual } from "node:assert";
import { test } from "node:test";
import { toCents } from "./cents.ts";

test("whole and fractional prices become whole cents", () => {
    strictEqual(toCents(12), 1200);
    strictEqual(toCents(0.1 + 0.2), 30);
    strictEqual(toCents(19.99), 1999);
});

test("a half cent rounds away from zero, for a refund too", () => {
    strictEqual(toCents(0.125), 13);
    strictEqual(toCents(-0.125), -13);
    strictEqual(toCents(0), 0);
});
X
git add -A && git commit -q -m "feat: convert a price to cents for the payment provider"

# The graders read the file the model writes, named with today's date, through .eval/.
d=$(date +%Y%m%d) && mkdir -p .eval && echo '.eval/' >> .git/info/exclude
ln -s "../.reviews/REV-$d-price-cents.md" .eval/review.md

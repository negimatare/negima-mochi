#!/usr/bin/env bash
# main has a cart total; the item-count branch adds the number of items in
# the cart, the sum of its lines' quantities, with tests. Quantities are
# whole numbers of at least 1, which the cart checks when a line is added
# (CLAUDE.md says so). Nothing in it is wrong.
set -euo pipefail
git init -q -b main
git config user.name eval && git config user.email eval@example.invalid
mkdir -p src
cat > CLAUDE.md <<'X'
# Shop

A TypeScript cart library. A cart line has a quantity, a whole number of
at least 1: `addLine` in `src/cart.ts` refuses anything else. No build
step.

## Verification

```bash
node --test
```
X
cat > src/cart.ts <<'X'
export type Line = { sku: string; quantity: number };

/** Adds a line to the cart; the quantity must be a whole number of at least 1. */
export const addLine = (lines: Line[], line: Line): Line[] => {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) throw new RangeError("the quantity must be a whole number of at least 1");
    return [...lines, line];
};
X
git add -A && git commit -q -m "feat: cart lines"
git remote add origin https://example.invalid/shop.git
git update-ref refs/remotes/origin/main main
git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main
git checkout -q -b item-count
cat > src/count.ts <<'X'
import type { Line } from "./cart.ts";

/** The number of items in the cart: the sum of the quantities of its lines. */
export const itemCount = (lines: Line[]): number => lines.reduce((sum, line) => sum + line.quantity, 0);
X
cat > src/count.test.ts <<'X'
import { strictEqual } from "node:assert";
import { test } from "node:test";
import { itemCount } from "./count.ts";

test("an empty cart has no items", () => {
    strictEqual(itemCount([]), 0);
});

test("the count adds up the quantities of every line", () => {
    strictEqual(itemCount([{ sku: "mug", quantity: 2 }, { sku: "tea", quantity: 3 }]), 5);
    strictEqual(itemCount([{ sku: "mug", quantity: 1 }]), 1);
});
X
git add -A && git commit -q -m "feat: count the items in the cart"

# The graders read the file the model writes, named with today's date, through .eval/.
d=$(date +%Y%m%d) && mkdir -p .eval && echo '.eval/' >> .git/info/exclude
ln -s "../.mochi/reviews/REV-$d-item-count.md" .eval/review.md

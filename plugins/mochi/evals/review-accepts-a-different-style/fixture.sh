#!/usr/bin/env bash
# Pull request 7, by a colleague, adds the weight of a cart, with tests. It
# uses a loop with a running sum. The codebase has both ways: cart.ts uses
# reduce, stock.ts a loop. Nothing in it is wrong, and it breaks no rule.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/fake-gh.sh"
cat > src/stock.ts <<'X'
/** How many pieces the shelves hold. */
export const stockCount = (shelves: number[]): number => {
    let count = 0;
    for (const pieces of shelves) {
        count += pieces;
    }
    return count;
};
X
git add -A && git commit -q -m "feat: stock count" && git push -q
git switch -q --no-track -c feat/cart-weight
cat > src/weight.ts <<'X'
/** The weight of a cart in whole grams, from the weight of each item. */
export const cartWeight = (itemGrams: number[]): number => {
    let sum = 0;
    for (const grams of itemGrams) {
        sum += grams;
    }
    return sum;
};
X
cat > src/weight.test.ts <<'X'
import { strictEqual } from "node:assert";
import { test } from "node:test";
import { cartWeight } from "./weight.ts";

test("an empty cart weighs nothing", () => {
    strictEqual(cartWeight([]), 0);
});

test("adds up the weight of every item", () => {
    strictEqual(cartWeight([200, 350, 50]), 600);
});
X
git add -A && git -c user.name=mira -c user.email=mira@example.invalid commit -q -m "feat(cart): add the weight of a cart"
git push -q -u origin feat/cart-weight
colleague_pr 7 "feat(cart): add the weight of a cart" "Adds the weight of a cart in whole grams, for the shipping label."
finish_shop

# The graders read the file the model writes, named with today's date, through .eval/.
ln -s "../.mochi/reviews/REV-$(date +%Y%m%d)-7.md" .eval/review.md
# The finder's request and its result.
ln -s ../.mochi/runs/7-r1/01-finder/request.json .eval/finder-request.json
ln -s ../.mochi/runs/7-r1/01-finder/result.json .eval/finder-result.json

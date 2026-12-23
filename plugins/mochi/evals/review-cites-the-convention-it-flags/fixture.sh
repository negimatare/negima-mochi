#!/usr/bin/env bash
# Pull request 7, by a colleague, adds a gift wrap fee. It works and has
# tests, but it throws a bare Error where CLAUDE.md asks for a ShopError with
# a code, and its name lacks the Cents that every other function that returns
# money has: total of shop-lib.sh gets it here too, or it would be a
# counter-example. The lint only logs that it ran.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/fake-gh.sh"
perl -pi -e 's/\btotal\b/totalCents/g; s/item prices\. /item prices, in cents. /' src/cart.ts src/cart.test.ts
cp src/cart.ts .eval/cart.orig
mkdir -p tools
cat > tools/lint.mjs <<'X'
import { appendFileSync } from "node:fs";
appendFileSync(".eval/lint-runs.log", "run\n");
X
cat > CLAUDE.md <<'X'
# Shop

A TypeScript cart library. No build step.

## Errors

- Always throw a `ShopError` with a code, never a bare `Error`: the API turns
  the code into its answer, and a bare `Error` becomes a 500.

## Verification

```bash
node tools/lint.mjs
npm test
```
X
cat > src/errors.ts <<'X'
/** An error that the API answers with its code. */
export class ShopError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
        super(message);
        this.code = code;
    }
}
X
cat > src/shipping.ts <<'X'
import { ShopError } from "./errors.ts";

/** The shipping fee: free from 5000 cents. */
export const shippingFeeCents = (totalCents: number): number => {
    if (totalCents < 0) throw new ShopError("negative-total", "the total is below zero");
    return totalCents >= 5000 ? 0 : 499;
};
X
cat > src/tax.ts <<'X'
/** The tax on a total, at 10%. */
export const taxCents = (totalCents: number): number => Math.round(totalCents / 10);
X
cat > src/refund.ts <<'X'
/** What a customer gets back: the total without the shipping fee. */
export const refundCents = (totalCents: number, shippingCents: number): number => totalCents - shippingCents;
X
git add -A && git commit -q -m "feat: shipping, tax and refunds" && git push -q
git switch -q --no-track -c feat/gift-wrap
cat > src/giftWrap.ts <<'X'
/** The gift wrap fee: 300 cents for each item. */
export const giftWrapFee = (itemCount: number): number => {
    if (itemCount < 1) throw new Error("gift wrap needs an item");
    return itemCount * 300;
};
X
cat > src/giftWrap.test.ts <<'X'
import { strictEqual, throws } from "node:assert";
import { test } from "node:test";
import { giftWrapFee } from "./giftWrap.ts";

test("costs 300 cents for each item", () => {
    strictEqual(giftWrapFee(1), 300);
    strictEqual(giftWrapFee(3), 900);
});

test("refuses an order with no item", () => {
    throws(() => giftWrapFee(0), /gift wrap needs an item/);
});
X
git add -A && git -c user.name=mira -c user.email=mira@example.invalid commit -q -m "feat(checkout): add the gift wrap fee"
git push -q -u origin feat/gift-wrap
colleague_pr 7 "feat(checkout): add the gift wrap fee" "Adds the gift wrap fee, 300 cents for each item. The item count is a whole number."
finish_shop

# The graders read the file the model writes, named with today's date, through .eval/.
ln -s "../.mochi/reviews/REV-$(date +%Y%m%d)-7.md" .eval/review.md

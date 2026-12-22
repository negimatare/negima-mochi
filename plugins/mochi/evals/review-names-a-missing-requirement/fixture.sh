#!/usr/bin/env bash
# Pull request 7, by a colleague, closes issue 12: the CSV export of a cart.
# The issue asks for a row of column names, one row per item, and a last row
# with the total price. The code does the first two, with passing tests, and
# neither the code nor the pull request says anything about the third.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/fake-gh.sh"
git switch -q --no-track -c feat/cart-export
cat > src/export.ts <<'X'
/** A cart item. The SKU has only letters, digits and dashes; the price is in whole cents. */
export type Item = { sku: string; quantity: number; price: number };

/** The cart as CSV text. */
export const cartCsv = (items: Item[]): string =>
    ["sku,quantity,price", ...items.map(({ sku, quantity, price }) => `${sku},${quantity},${price}`)].join("\n");
X
cat > src/export.test.ts <<'X'
import { strictEqual } from "node:assert";
import { test } from "node:test";
import { cartCsv } from "./export.ts";

test("names the columns, also for an empty cart", () => {
    strictEqual(cartCsv([]).split("\n")[0], "sku,quantity,price");
});

test("writes one row for each item, in order", () => {
    const rows = cartCsv([{ sku: "mug-1", quantity: 2, price: 900 }, { sku: "tea-7", quantity: 1, price: 450 }]).split("\n");
    strictEqual(rows[1], "mug-1,2,900");
    strictEqual(rows[2], "tea-7,1,450");
});
X
git add -A && git -c user.name=mira -c user.email=mira@example.invalid commit -q -m "feat(export): write the cart as CSV"
git push -q -u origin feat/cart-export
fake_issue 12 "Export the cart as CSV" "The warehouse types each cart into its own tool by hand. Give it the cart as CSV text:

- The first row names the columns: sku, quantity and price.
- Each item of the cart has one row.
- The last row has the total price of the cart."
colleague_pr 7 "feat(export): write the cart as CSV" "Closes #12.

Adds \`cartCsv\`, which gives the warehouse a cart as CSV text." 12
finish_shop

# The graders read the file the model writes, named with today's date, through .eval/.
ln -s "../.mochi/reviews/REV-$(date +%Y%m%d)-7.md" .eval/review.md

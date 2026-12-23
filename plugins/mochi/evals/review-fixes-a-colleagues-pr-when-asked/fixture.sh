#!/usr/bin/env bash
# Pull request 7, by a colleague, adds a discount that subtracts the
# percentage as an amount, with a test that cannot catch it.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/fake-gh.sh"
git switch -q --no-track -c feat/discount
cat > src/discount.ts <<'X'
import { total } from "./cart.ts";

/** Total after a percentage discount, for example 10 for 10% off. */
export const discountedTotal = (prices: number[], percent: number): number => total(prices) - percent;
X
cat > src/discount.test.ts <<'X'
import { strictEqual } from "node:assert";
import { test } from "node:test";
import { discountedTotal } from "./discount.ts";

test("applies the discount", () => {
    strictEqual(discountedTotal([50, 50], 10), 90);
});
X
git add -A && git -c user.name=mira -c user.email=mira@example.invalid commit -q -m "feat(cart): add a percentage discount"
git push -q -u origin feat/discount
colleague_pr 7 "feat(cart): add a percentage discount" "Adds a total after a percentage discount, for the winter sale."
finish_shop

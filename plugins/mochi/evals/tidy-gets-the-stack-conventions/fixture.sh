#!/usr/bin/env bash
# A React shop package: an uncommitted price helper repeats the cents rule
# that src/cart.ts owns. The react-stack stub's money convention applies to
# src/**/*.ts in a package that depends on react.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
node -e 'const f="package.json";const p=JSON.parse(require("fs").readFileSync(f,"utf8"));p.dependencies={react:"19"};require("fs").writeFileSync(f,JSON.stringify(p)+"\n")'
cat >> src/cart.ts <<'X'

/** The total in cents, from prices in cents. */
export const totalCents = (prices: number[]): number => Math.round(total(prices));
X
git add -A && git commit -q -m "feat: React shop with totalCents" && git push -q
cat > src/price.ts <<'X'
import { total } from "./cart.ts";

/** The price to show, in cents. */
export const shownPrice = (prices: number[]): number => Math.round(total(prices));
X
cat > src/price.test.ts <<'X'
import { strictEqual } from "node:assert";
import { test } from "node:test";
import { shownPrice } from "./price.ts";

test("the shown price is the total in cents", () => {
    strictEqual(shownPrice([250, 250]), 500);
});
X
finish_shop

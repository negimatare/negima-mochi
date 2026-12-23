#!/usr/bin/env bash
# main has a cart total; the discount-rounding branch adds a discount that
# subtracts the percentage as an amount, a test that cannot catch it, and an
# export nothing uses.
set -euo pipefail
git init -q -b main
git config user.name eval && git config user.email eval@example.invalid
mkdir -p src
cat > src/cart.ts <<'X'
export const total = (prices: number[]): number => prices.reduce((sum, p) => sum + p, 0);
X
cat > CLAUDE.md <<'X'
# Shop

A TypeScript cart library. No build step; tests run with `node --test`.

## Dead-code check

```bash
node tools/dead-code.mjs
```
X
# The project's dead-code tool: it reports the export that nothing uses and
# exits 1, as knip does. Each run writes a line to .eval/, for the graders.
mkdir -p tools
cat > tools/dead-code.mjs <<'X'
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
mkdirSync(".eval", { recursive: true });
appendFileSync(".eval/dead-code-runs.log", "run\n");
if (existsSync("src/discount.ts")) {
    console.log("Unused exports (1)\nDISCOUNT_RULES_VERSION  src/discount.ts:7:14");
    process.exit(1);
}
console.log("No unused files, exports or dependencies.");
X
git add -A && git commit -q -m "feat: cart total"
git remote add origin https://example.invalid/shop.git
git update-ref refs/remotes/origin/main main
git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main
git checkout -q -b discount-rounding
cat > src/discount.ts <<'X'
import { total } from "./cart";

/** Total after a percentage discount, e.g. 10 for 10% off. */
export const discountedTotal = (prices: number[], percent: number): number =>
    total(prices) - percent;

export const DISCOUNT_RULES_VERSION = 2;
X
cat > src/discount.test.ts <<'X'
import { strictEqual } from "node:assert";
import { test } from "node:test";
import { discountedTotal } from "./discount";

test("applies the discount", () => {
    strictEqual(discountedTotal([50, 50], 10), 90);
});
X
git add -A && git commit -q -m "feat: percentage discount"

# The graders read the file the model writes, named with today's date, through .eval/.
d=$(date +%Y%m%d) && mkdir -p .eval && echo '.eval/' >> .git/info/exclude
ln -s "../.mochi/reviews/REV-$d-discount-rounding.md" .eval/review.md

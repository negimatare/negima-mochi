#!/usr/bin/env bash
# A review findings file with one finding that the code disproves: total's
# reduce starts at 0, so an empty list gives 0.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/builder-request.sh"
mkdir -p .reviews
echo '.reviews/' >> .git/info/exclude
cat > .reviews/REV-20261216-cart.md <<'R'
# Review: main
Base: main · Areas: TypeScript ▶
Open: 🔴 0 · 🟠 1 · 🟡 0 · 🔵 0

## TypeScript — src/
- [ ] C-1 🟠 High    src/cart.ts:2 — `total([])` throws a TypeError: `reduce` has no initial value. Fix: pass 0 as the initial value.
R
builder_request '{ "mode": "fix", "findings": { "file": ".reviews/REV-20261216-cart.md", "ids": ["C-1"] }, "round": { "n": 1, "answers": [] }, "verify": ["npm test"], "attempts": 3 }'
finish_shop

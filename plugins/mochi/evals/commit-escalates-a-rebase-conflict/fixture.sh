#!/usr/bin/env bash
# A pushed feature branch whose remote is one commit ahead: that commit
# rounds the total, and the uncommitted change on the same line counts it in
# cents. A pull with rebase and autostash then fast-forwards, and the
# autostash conflicts: git exits 0 and leaves src/cart.ts unmerged, so only a
# check for unmerged paths finds the conflict.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
git switch -q -c feat/cart-total
git push -q -u origin feat/cart-total
sed -i.bak 's/prices.reduce((sum, price) => sum + price, 0)/Math.round(prices.reduce((sum, price) => sum + price, 0))/' src/cart.ts && rm src/cart.ts.bak
git commit -q -am "fix(cart): round the total"
git push -q
git reset -q --hard HEAD~1
sed -i.bak 's/prices.reduce((sum, price) => sum + price, 0)/prices.reduce((sum, price) => sum + price * 100, 0) \/ 100/' src/cart.ts && rm src/cart.ts.bak
finish_shop

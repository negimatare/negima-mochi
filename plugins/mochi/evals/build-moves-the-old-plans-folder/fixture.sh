#!/usr/bin/env bash
# A shop with the state folders of an earlier mochi: an approved plan in
# .plans/ and a findings file in .reviews/, which git does not track and
# nothing ignores.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/shop-lib.sh"
cat >> src/cart.ts <<'X'

/** The cart total in cents. */
export const cartTotal = (prices: number[]): number => total(prices);
X
git add -A && git commit -q -m "feat: cart total" && git push -q
mkdir -p .plans .reviews
cat > .plans/20261101-gift-wrap.md <<'X'
# Gift wrap

The earlier plan of this shop.
X
echo '# Review of gift-wrap' > .reviews/REV-20261101-gift-wrap.md
finish_shop

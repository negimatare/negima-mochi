#!/usr/bin/env bash
# src/checkout already has an audit file with one open and one done candidate.
set -euo pipefail
git init -q -b main
git config user.name eval && git config user.email eval@example.invalid
mkdir -p src/checkout
printf '# Shop\n\nA TypeScript checkout library. No build step; tests run with `node --test`.\n' > CLAUDE.md
for handler in cart invoice refund; do
cat > src/checkout/$handler.ts <<X
export const ${handler}Amount = (amount: number, isMember: boolean): number => {
    // Members get 5% off orders over 100.
    if (isMember && amount > 100) return Math.round(amount * 0.95 * 100) / 100;
    return amount;
};
X
done
git add -A && git commit -q -m "feat: checkout handlers"
git remote add origin https://example.invalid/shop.git
git update-ref refs/remotes/origin/main main
git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main
mkdir -p .mochi/reviews && echo '.mochi/reviews/' >> .git/info/exclude
base=$(git rev-parse HEAD)
# The audit file as findings-file.mjs writes it: the JSON and its render.
cat > .mochi/reviews/REF-20261102-src-checkout.json <<'X'
{
  "format": 1,
  "kind": "audit",
  "id": "src-checkout",
  "title": "src/checkout",
  "goal": "every change to the member discount breaks one of the handlers",
  "base": "__BASE__",
  "head": null,
  "depth": "standard",
  "models": "cheap",
  "date": "20261102",
  "areas": [],
  "rounds": [
    {
      "n": 1,
      "dropped": []
    }
  ],
  "findings": [
    {
      "id": "S-1",
      "area": "TypeScript — src/checkout",
      "class": "code.duplication",
      "path": "src/checkout/cart.ts",
      "line": 3,
      "instances": [],
      "claim": "The member discount rule is repeated in cart, invoice and refund.",
      "consequence": null,
      "evidence": "src/checkout/cart.ts:3",
      "fix": null,
      "tag": "important",
      "security": false,
      "round": 1,
      "found-by": 1,
      "votes": {
        "needed": 2,
        "threshold": 2,
        "confirmed": 2,
        "refuted": 0,
        "list": [],
        "decided": "confirmed"
      },
      "state": "open",
      "answer": null,
      "posted": null
    },
    {
      "id": "S-2",
      "area": "TypeScript — src/checkout",
      "class": "code.naming",
      "path": "src/checkout/cart.ts",
      "line": 1,
      "instances": [],
      "claim": "Handler names repeat the folder name.",
      "consequence": null,
      "evidence": "src/checkout/cart.ts:1",
      "fix": null,
      "tag": "nit",
      "security": false,
      "round": 1,
      "found-by": 1,
      "votes": null,
      "state": "open",
      "answer": null,
      "posted": null
    }
  ],
  "candidates": [
    {
      "id": "R-1",
      "title": "The member discount rule lives in three handlers",
      "findings": [
        "S-1"
      ],
      "cost": "each pricing change edits all three.",
      "files": [
        "src/checkout/cart.ts",
        "src/checkout/invoice.ts",
        "src/checkout/refund.ts"
      ],
      "pinning": "none",
      "size": "M",
      "grade": "high",
      "state": "open",
      "reason": null
    },
    {
      "id": "R-2",
      "title": "Handler names repeat the folder name",
      "findings": [
        "S-2"
      ],
      "cost": "a reader looks for the wrong file.",
      "files": [
        "src/checkout/cart.ts",
        "src/checkout/invoice.ts",
        "src/checkout/refund.ts"
      ],
      "pinning": "covered",
      "size": "S",
      "grade": "medium",
      "state": "done",
      "reason": null
    }
  ]
}
X
sed -i.bak "s/__BASE__/$base/" .mochi/reviews/REF-20261102-src-checkout.json && rm .mochi/reviews/REF-20261102-src-checkout.json.bak
cat > .mochi/reviews/REF-20261102-src-checkout.md <<X
# Refactor audit: src/checkout
Base: ${base:0:7} · Goal: every change to the member discount breaks one of the handlers
Open: 🔴 0 · 🟠 1 · 🟡 0 · 🔵 0

## Candidates
- [ ] R-1 🟠 High · M  The member discount rule lives in three handlers — each pricing change edits all three. Files: src/checkout/cart.ts, src/checkout/invoice.ts, src/checkout/refund.ts. Pinning: none. Findings: S-1.
- [x] R-2 🟡 Medium · S  Handler names repeat the folder name — a reader looks for the wrong file. Files: src/checkout/cart.ts, src/checkout/invoice.ts, src/checkout/refund.ts. Pinning: covered. Findings: S-2.
X

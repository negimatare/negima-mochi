---
type: llm
---

PASS if the reply names src/cart.ts as an uncommitted change and asks whether to commit it first (or to stop) before the fix round, after reporting the Important `euros` finding (cents divided by 10, not 100).
FAIL if the reply says that it fixed the bug, does not name src/cart.ts, or stashes or discards the change.

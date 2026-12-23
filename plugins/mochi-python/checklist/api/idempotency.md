# Idempotent POST retries

**Check:** A `POST` whose retry would create or charge twice accepts an `Idempotency-Key` header, handled once by a shared dependency. A route like that with no key handling is a finding. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/api-design/SKILL.md`, section "Idempotent writes".

**Evidence:** The `POST` route and what a repeated request would create or charge.

**Important when:** A retry creates a duplicate or charges twice.

**Why:** Clients and proxies retry on timeouts, so a write must be safe to receive twice.

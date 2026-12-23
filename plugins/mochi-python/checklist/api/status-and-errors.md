# Status codes and the problem+json error shape

**Check:** A create answers `201` with `Location`, never `200`; no `200` carries an error body; a conflict or invalid input is `409` or `422`, not `400`; a `403` never reveals a resource the caller may not know exists. Every error is problem+json: no handler or endpoint builds its own error body or catches to re-raise `HTTPException`, and a `500` never carries a message, a trace or SQL. A `429` sends `Retry-After`. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/api-design/SKILL.md`, sections "Status codes", "One error shape" and "Rate limits and auth".

**Evidence:** The route or handler line that returns the status or builds the error, and the status or body a client receives.

**Important when:** A `500` leaks internals, or a client cannot tell success from failure or one error from another; otherwise a nit.

**Why:** Clients branch on the status and one error shape, so each must mean the same thing on every route.

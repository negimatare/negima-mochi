# Health checks and the request id

**Check:** A liveness check does no I/O. A readiness check gives each dependency a timeout and answers without error detail. The request id is kept in every log line and every problem body, never dropped. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/api-design/SKILL.md`, section "Health and observability".

**Evidence:** The health route and its I/O or missing timeout, the error detail it returns, or the log or problem path that drops the request id.

**Important when:** A liveness check can fail or hang on a dependency, so the platform restarts healthy instances, a readiness check can hang or leak detail, or a request can no longer be traced through its logs.

**Why:** Health checks decide restarts and routing, and the request id is how one request is traced.

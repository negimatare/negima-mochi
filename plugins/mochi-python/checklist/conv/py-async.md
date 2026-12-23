# No blocking call in async code

**Check:** An `async def` awaits only async I/O. A blocking call inside it (a sync SDK, `requests`, `time.sleep`, file or CPU-heavy work) is a finding: make the function a plain `def` or move the call to a thread. Every outbound call has a timeout. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/service-layer/SKILL.md`, section "Async".

**Evidence:** The blocking call and the `async def` that contains it, or the outbound call with no timeout, at its path and line.

**Important when:** The blocking call is in an async request path, so it stalls every request on the worker, or a missing timeout lets one slow dependency hang requests.

**Why:** One blocking call in an event loop blocks every request that loop serves.

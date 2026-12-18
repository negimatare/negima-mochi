# The OpenAPI spec matches the code and is current

**Check:** Each exception a handler can raise maps to a status the route's `responses=` documents, no documented status is one the code cannot return, and the return annotation is the schema actually returned. An auth dependency declares its scheme in OpenAPI. When routes or schemas change, the committed spec changes with them and the generated clients are regenerated; a generated file is never edited by hand, and a spec test exists that can fail. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/openapi/SKILL.md`, sections "Each route" and "The committed spec", and `${CLAUDE_PLUGIN_ROOT}/skills/api-design/SKILL.md`, section "Rate limits and auth".

**Evidence:** The route and the exception, status or return type that does not match the spec, the auth dependency without a scheme, or the changed routes against `git diff <base>...HEAD --stat` showing the spec or clients unchanged or hand-edited.

**Important when:** The spec documents what the code does not do, or the committed spec or clients are stale, so generated clients are wrong.

**Why:** Clients are generated from the spec, so a spec that drifts from the code ships wrong clients.

# Explicit types at the domain and handlers

**Check:** No `Any` in the domain or in a handler signature. A `cast` sits only at an untyped boundary, with a comment. A value that can be absent is typed `X | None`, never a sentinel or an empty string. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/domain-model/SKILL.md`, section "Types".

**Evidence:** The `Any`, the `cast`, or the absent value with its type, at its path and line.

**Important when:** The loose type hides a real case from the type checker, such as an unhandled `None`; otherwise a nit.

**Why:** Exact types let the type checker find the cases a reader would miss.

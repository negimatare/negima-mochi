# Handler and unit-of-work shape

**Check:** A handler takes a command and its dependencies, never the request schema, and a write returns nothing or the new id, never a response schema (query slices excepted). Nothing commits outside the unit of work, and one transaction changes one aggregate. A side effect in another module is an event, not a call into that module's handler, and only `bootstrap.py` maps events to handlers. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/service-layer/SKILL.md`, sections "A slice's handler", "Unit of work", "Events after commit" and "Query slices read directly", and `${CLAUDE_PLUGIN_ROOT}/skills/domain-model/SKILL.md`, section "Entities and aggregates".

**Evidence:** The handler signature or return, the `commit()` call, the two aggregates changed in one transaction, the cross-module call, or the event wiring outside `bootstrap.py`, at its path and line.

**Important when:** A commit happens outside the unit of work, or two aggregates change in one transaction, so a failure can leave a partial write; a schema in the signature is Important when the use case can no longer run without HTTP.

**Why:** A handler that owns one transaction through the unit of work runs the same from an endpoint, an event or a test.

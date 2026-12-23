# A pure domain

**Check:** `domain/` imports only the standard library, its own module's domain and the error categories in `shared/errors.py`: no framework, no `adapters/`, no settings. A rule never reads the clock, the database or an API; the handler passes in what it needs. A value object is immutable and cannot be built invalid; an exception is named after the rule it guards, never `ValueError` or a message string. States that would be booleans able to contradict each other are a sum type, and a `match` on a sum type ends in `assert_never`. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/architecture/SKILL.md`, section "Rules", and `${CLAUDE_PLUGIN_ROOT}/skills/domain-model/SKILL.md`, sections "Value objects", "States as sum types", "Rules never do I/O" and "Events and exceptions".

**Evidence:** The import, the I/O or clock read, the mutable or unvalidated value object, the generic exception, the contradicting booleans, or the `match` without `assert_never`, at its path and line.

**Important when:** Domain code imports a framework or does I/O, so the rule can no longer be tested without that framework or a database; the other breaks are Important when they let an invalid state exist or an unhandled state pass the type check.

**Why:** A domain with no framework and no I/O is the part that survives swapping every edge.

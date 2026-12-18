# Casts only at untyped boundaries

**Check:** The rule lives in `${CLAUDE_PLUGIN_ROOT}/skills/state-and-di/SKILL.md`, section "Casts"; the project's `CLAUDE.md` wins where it differs. Flag an `as` cast outside an untyped boundary (the JSON wire response, a loosely typed event), or one without a comment. A cast never papers over a type the code can model. Skip what a rule set to `error` in the project's `eslint.config.js` already fails on, but report a violation of a rule set to `warn`, which passes lint; existing code that breaks the rule is no reason to accept a new break.

**Evidence:** The `path:line` of the cast, and the boundary it sits at or the type that could be modelled instead.

**Important when:** The cast papers over a type that does not match the value, so the compiler no longer catches a real mismatch; otherwise a nit.

**Why:** A cast turns off the type check at that point, so it belongs only where there is no type to check against.

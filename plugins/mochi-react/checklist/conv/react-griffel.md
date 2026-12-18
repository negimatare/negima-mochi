# Griffel styles use Fluent tokens

**Check:** The rule lives in `${CLAUDE_PLUGIN_ROOT}/skills/components-and-styling/SKILL.md`, section "Griffel", rule 4 "Tokens over magic values"; the project's `CLAUDE.md` wins where it differs. Flag a magic value where a Fluent token exists, for example `999px` instead of `tokens.borderRadiusCircular`. This item covers only magic values that break themes; the section's other rules are style and not part of it. Skip what a rule set to `error` in the project's `eslint.config.js` already fails on, but report a violation of a rule set to `warn`, which passes lint; existing code that breaks the rule is no reason to accept a new break.

**Evidence:** The `path:line` of the value, and the Fluent token that replaces it.

**Important when:** The value does not follow a theme change, for example a hard-coded colour that stays the same in another theme; otherwise a nit.

**Why:** Fluent tokens follow the active theme, and a magic value does not.

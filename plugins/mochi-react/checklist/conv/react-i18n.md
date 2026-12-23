# User-facing text goes through t()

**Check:** The rules live in `${CLAUDE_PLUGIN_ROOT}/skills/i18n/SKILL.md`, sections "Rules" and "Never translated"; the project's `CLAUDE.md` wins where it differs. Flag user-facing text that does not go through `t()`; a key added to one locale file but not the others; a translated language autonym or brand name. Skip what a rule set to `error` in the project's `eslint.config.js` already fails on, but report a violation of a rule set to `warn`, which passes lint; existing code that breaks the rule is no reason to accept a new break.

**Evidence:** The `path:line` of the string, or the key and the locale files that lack it.

**Important when:** A user-facing string is hard-coded, so users of other languages see it untranslated; otherwise a nit.

**Why:** Text outside `t()` and the locale files cannot follow the user's language.

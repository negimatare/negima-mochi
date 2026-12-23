# Effects only synchronize with an external system

**Check:** The rule lives in `${CLAUDE_PLUGIN_ROOT}/skills/state-and-di/SKILL.md`, section "Effects are for external systems"; the project's `CLAUDE.md` wins where it differs. An effect synchronizes with something outside React, so flag an effect with no external system to synchronize with: state derived from props or state (compute it during render), a reset a `key` would do, logic that belongs in an event handler, a parent notified from an effect (call `onChange` in the same handler). The `react-hooks` `recommended` rules catch the first two cases. Skip what a rule set to `error` in the project's `eslint.config.js` already fails on, but report a violation of a rule set to `warn`, which passes lint; existing code that breaks the rule is no reason to accept a new break.

**Evidence:** The `path:line` of the effect, and the render-time value, `key` or event handler that replaces it.

**Important when:** The effect leaves state one render behind what it mirrors, or runs logic away from the user action that caused it; otherwise a nit.

**Why:** An effect with nothing outside React to synchronize with adds a render and a way for state to go stale.

# Memoization, lazy loading and long lists follow the rules

**Check:** The rules live in `${CLAUDE_PLUGIN_ROOT}/skills/performance/SKILL.md`, sections "Memoization", "Lazy screens" and "Long lists"; the project's `CLAUDE.md` wins where it differs. Flag a `useMemo`, `useCallback` or `memo` the project's compiler setting does not allow: with React Compiler no new ones, without it only where identity matters or for a calculation measured as slow. Flag `lazy` called inside a component, and a list that can grow past a few hundred rows without a virtualizer. Skip what a rule set to `error` in the project's `eslint.config.js` already fails on, but report a violation of a rule set to `warn`, which passes lint; existing code that breaks the rule is no reason to accept a new break.

**Evidence:** The `path:line`, and for memoization the compiler setting you found (`babel-plugin-react-compiler` in the dev dependencies and wired in the Vite or Babel config, or absent).

**Important when:** `lazy` inside a component resets the screen's state on every render, or a list that grows past a few hundred rows renders without a virtualizer; otherwise a nit.

**Why:** Memoization that the compiler or the identity rules do not call for is noise, while a reset screen or an unvirtualized long list is a cost users feel.

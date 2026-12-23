# Async and pending state have one source

**Check:** The rule lives in `${CLAUDE_PLUGIN_ROOT}/skills/state-and-di/SKILL.md`, section "Async state"; the project's `CLAUDE.md` wins where it differs. Flag hand-written `useState` flags for `isLoading` / `error` / `data` instead of one union on `status`. Flag a hand-written `isPending` `useState` for a user action instead of `useTransition` or `useActionState`, outside a React Hook Form submit, which the forms item covers. Skip what a rule set to `error` in the project's `eslint.config.js` already fails on, but report a violation of a rule set to `warn`, which passes lint; existing code that breaks the rule is no reason to accept a new break.

**Evidence:** The `path:line` of the flags, and the `status` union or hook that replaces them.

**Important when:** The flags can contradict each other (loading and an error at once) and the screen renders from them; otherwise a nit.

**Why:** One union on `status` cannot hold contradictory states, and a new state is a compile error where it is not handled.

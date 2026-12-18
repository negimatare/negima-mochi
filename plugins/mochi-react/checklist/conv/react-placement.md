# Code sits in the layer and hook it belongs to

**Check:** The rules live in `${CLAUDE_PLUGIN_ROOT}/skills/architecture/SKILL.md`, section "Rules", and in `${CLAUDE_PLUGIN_ROOT}/skills/state-and-di/SKILL.md`, sections "Logic hooks", "Shared state without prop drilling" and "Service clients through context"; the project's `CLAUDE.md` wins where it differs. Flag a component in `common/` with a single consumer; logic in a component that belongs in a `useX` hook (three or more `useState` calls, or any `useEffect`, left once the effect findings are applied); a `useX` hook with nothing to extract; a client built inside a hook or threaded through props instead of read from context; a prop forwarded through three or more components that do not use it; a slice reaching into another slice. Follow each prop of a component you review down its children, and count the components that only pass it on. Skip what a rule set to `error` in the project's `eslint.config.js` already fails on, but report a violation of a rule set to `warn`, which passes lint; existing code that breaks the rule is no reason to accept a new break.

**Evidence:** The `path:line` of the code, and what places it: the one consumer of a `common/` component, the `useState` and `useEffect` calls left in the component, or the chain of components that only forward a prop.

**Important when:** A slice reaches into another slice, or a client is built in a hook or threaded through props, so tests cannot pass a fake to the real provider; otherwise a nit.

**Why:** Code in the wrong layer or component couples parts that the layering keeps apart, and the next change has to touch more of them.

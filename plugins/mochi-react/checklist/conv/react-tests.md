# Tests go through providers and assert behaviour

**Check:** The rules live in `${CLAUDE_PLUGIN_ROOT}/skills/testing/SKILL.md`, sections "Behaviour, not snapshots", "Queries", "Doubles through providers" and "Shared fixtures", and in `${CLAUDE_PLUGIN_ROOT}/skills/architecture/SKILL.md`, section "Layout" (`src/test/` is never imported by production code); the project's `CLAUDE.md` wins where it differs. Flag a snapshot as the main assertion; a `vi.mock` of a client module instead of a provider double; a fixture promoted to `src/test/` with one consumer; a `data-testid` removed while another test still queries it; production code that imports test code. Skip what a rule set to `error` in the project's `eslint.config.js` already fails on, but report a violation of a rule set to `warn`, which passes lint; existing code that breaks the rule is no reason to accept a new break.

**Evidence:** The `path:line`; for a removed `data-testid`, the test that still queries it; for a test import, the production file and the path it imports.

**Important when:** Production code imports test code, or a removed `data-testid` breaks the cross-component contract with a test that still queries it; otherwise a nit.

**Why:** A test that asserts behaviour through the real providers fails when the behaviour breaks, not when bytes or module layout change.

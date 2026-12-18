# Test conventions

**Check:** `mock.patch` never targets the project's own module: inject the dependency instead. A test asserts a fake's state, not which calls a mock received. No `time.sleep` or real-time wait. A parametrize has rows that take different branches, each with an `id`. A rule the handler tests prove is not re-proven at the API level, a fixture used by two files is not duplicated, and an adapter test uses the production database, not SQLite. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/testing/SKILL.md`, sections "Where each test goes", "Fakes, not mocks", "Fixtures", "Time" and "Parametrize".

**Evidence:** The patch target, the call assertion, the sleep, the parametrize rows, the duplicated fixture or test, or the SQLite setup, at its path and line.

**Important when:** The test can pass while the behaviour breaks, can flake on timing, or misses what the production database does; otherwise a nit.

**Why:** Tests against fakes and a real database prove outcomes without tying them to the code's internals.

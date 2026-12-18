# Tests assert what a caller or user observes, not internals

**Check:** Look for tests that assert call order, private state, or internal helpers instead of what a caller or a user observes. A call assertion is fine when the call is itself the observable effect, for example a message sent to another service.

**Evidence:** The `path:line` of the structural assertion, and the observable result that the test could assert instead.

**Important when:** Never: a structural test is always a nit.

**Why:** A structural test breaks on every refactor and still passes when the behaviour is wrong.

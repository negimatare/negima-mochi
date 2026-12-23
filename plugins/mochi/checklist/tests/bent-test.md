# No test is weakened in the same change so the code passes

**Check:** Compare each test that the diff changes with its old version. Look for a removed or loosened assertion, an expected value changed to match new output, a case deleted, or a test skipped, in the same diff that changes the code under it. Decide whether the change to the test follows a real change of the intended behaviour, or only makes the new code pass.

**Evidence:** The removed and added lines of the test (`path:line`), what the old assertion checked, and the code change that made the old assertion fail.

**Important when:** The weakened test hid a real break: the old assertion described the behaviour that callers still expect.

**Why:** A test bent to pass turns a caught bug into a shipped one.

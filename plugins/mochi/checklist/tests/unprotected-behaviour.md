# Every new or changed behaviour has a test that fails if it breaks

**Check:** For each behaviour that the change adds or changes, find the test that would fail if that behaviour broke. Read the changed code and its tests in full, and follow the test to the code that it calls. Name the behaviour that has no such test, not a coverage number. Skip trivial code with no branch of its own.

**Evidence:** The `path:line` of the behaviour, the input or call that shows it, and the test files you read that do not cover it.

**Important when:** The behaviour matters to a caller or a user, so a break would ship with green tests. A behaviour that only matters on a rare path (a race, a restart, an input that production cannot send) is a nit at most.

**Why:** A behaviour with no test that can fail breaks silently at the next change.

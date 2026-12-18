# Tests use fakes for time, randomness and the network, and wait on conditions

**Check:** In the changed tests, look for real time, real randomness, or a real network call where a fake belongs. Look for a sleep used to wait, where the test should wait on a condition. Follow helpers and fixtures that the test calls, as the source is often there.

**Evidence:** The `path:line` of the real clock, random source, network call, or sleep, and the test that depends on it.

**Important when:** The test result can change from run to run with the same code, for example at a date boundary, on a slow machine, or with no network.

**Why:** A flaky test teaches the team to ignore failures and rerun until green.

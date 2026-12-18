# Every new or changed assertion can fail when the code is wrong

**Check:** Look for assertions that pass whatever the code does: a check of something already guaranteed, a substring match too loose to tell right from wrong, `> 0` where an exact value is known, or a bad input rejected for a second reason as well (an invalid date that also makes the range reversed). Trace what the code returns once the guard or the logic under test is gone. If the test still passes, it cannot fail. Do not edit files or run the tests to try it: the review proves the claim later by running the test against your mutant.

**Evidence:** The `path:line` of the assertion, the `path:line` of the code it should protect, and a mutation line in the evidence: `Mutation: <line> — <change>; the test still passes`.

**Important when:** The test is the only protection for a behaviour that matters, so the code can break and the test stays green.

**Why:** A test that cannot fail gives confidence that the code does not earn.

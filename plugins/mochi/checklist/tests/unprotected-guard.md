# Every guard or branch the change adds has a test that enters it

**Check:** For each guard or branch that the diff adds (an `if`, a `catch`, an early return, a fallback), find a test that enters it. Name the input that would reach it. A rare path is a race, a restart, or an input that production cannot send.

**Evidence:** The `path:line` of the guard, the input that reaches it, and a mutation line in the evidence: `Mutation: <line> — <change>; the test still passes`. For a rare-path guard give no `Mutation:` line, and write the fix as `none; no test is needed for <the rare path>`.

**Important when:** A real input reaches the guard and what it protects matters, so removing the guard would pass every test. A guard on a rare path is a nit at most, and its finding asks for no test, not even as an option.

**Why:** A guard that no test enters can be removed or inverted without anyone noticing.

# One concept changes in one place

**Check:** Look for one concept (a value, a rule, a format, a status) that forces edits in many files when it changes: the same literal, the same branch on a type, or the same list of cases kept in step by hand. Name the constant, config or module that would hold it.

**Evidence:** The `path:line` of each place that must change together, and the concept they share.

**Important when:** A change to the concept that misses one place breaks behaviour, and the area changes that concept often.

**Why:** Every change to the concept becomes a hunt, and the one place that is missed is a bug.

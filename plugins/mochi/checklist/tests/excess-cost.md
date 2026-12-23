# Tests protect the behaviour at the lowest cost

**Check:** Look for table cases that hit the same branch, a test duplicated at another level, and low-value edge cases. The project `CLAUDE.md` may say which test level a behaviour belongs at: a test at a costlier level than that is excess. Recommend which tests or cases to delete.

**Evidence:** The `path:line` of each redundant case or test, and the branch or the other test that already covers it.

**Important when:** Never: excess cost is always a nit.

**Why:** Each redundant test adds run time and upkeep and protects nothing new.

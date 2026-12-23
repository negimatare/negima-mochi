# Pagination on every list that can grow

**Check:** A list that can grow takes `limit` and `cursor` and returns a page. `limit` is capped. No `OFFSET` paging on a growing table, and no total count nobody asked for. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/api-design/SKILL.md`, section "Pagination on every list".

**Evidence:** The list route, its query parameters and the query, showing the missing cursor, the uncapped `limit`, the `OFFSET`, or the count.

**Important when:** A client cannot page through the list as it grows; flag it as unsure when it is not clear the list can grow.

**Why:** A list without a cursor gets slower and larger with every row until clients cannot read it.

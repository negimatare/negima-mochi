# Every new or changed query has an index for its filter and its order

**Check:** For every new or changed query, name the index that serves its filter and its order, from the schema: the schema dump or the migrations, and the models. A filter that no index serves scans whatever the leading index columns leave. Size that scan by what bounds it (the whole table, one tenant's rows), not by the range the caller asked for.

**Evidence:** The `path:line` of the query, and the schema line of the index that you found, or a statement that no index covers the filter. Never run `EXPLAIN` or any other command against a database: write `EXPLAIN: not run` in the evidence. When the severity rests on a table size that you could not see, say so in the evidence.

**Important when:** On a real path, the scan can make the statement exceed the configured timeout, or the query reads the wrong rows. A cost that only grows with data is a nit. Do not excuse it because existing queries do the same.

**Why:** A query with no index for its filter gets slower with every row until it times out in production.

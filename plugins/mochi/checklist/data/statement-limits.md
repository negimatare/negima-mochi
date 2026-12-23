# One statement's worst case stays inside the configured timeout

**Check:** Find the statement timeout that the project configures, in the database config. Compare one statement's worst case with it, sized by what bounds the rows the statement walks. A batch or keyset loop whose filter matches few rows makes a single statement walk most of the range to fill one batch.

**Evidence:** The `path:line` of the statement, the config line of the timeout (or a statement that none is configured), and the rows the worst case walks. Never run `EXPLAIN` or any other command against a database: write `EXPLAIN: not run` in the evidence. When the severity rests on a table size that you could not see, say so in the evidence.

**Important when:** A statement on a real path can exceed the configured timeout. A cost that only grows with data is a nit.

**Why:** A statement that exceeds the timeout fails the request or the job every time it meets the worst case.

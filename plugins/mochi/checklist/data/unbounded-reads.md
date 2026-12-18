# Nothing is read whole into memory without a cap

**Check:** Look for rows, files, or strings built whole in memory with no cap on what the input lets them reach. Find what bounds the input: a limit, a page size, a filter on one owner's rows. If nothing does, size it by the whole table or the largest input that a caller can send.

**Evidence:** The `path:line` of the read, and what the input lets it reach, or a statement that no cap exists. When the severity rests on a table or file size that you could not see, say so in the evidence.

**Important when:** On a real path, the read can run the process out of memory. A cost that only grows with data is a nit.

**Why:** An unbounded read works in development and crashes the process when the data grows.

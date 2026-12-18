# Writes take the transaction or lock their invariant needs, and migrations do not stall large tables

**Check:** For each write, name the invariant it keeps (a balance, a unique slot, a count) and check that it takes the transaction or the lock that the invariant needs. For each migration or backfill, check whether it locks or rewrites a large table, or runs in one transaction over all of its rows.

**Evidence:** The `path:line` of the write or the migration step, the invariant or the table it touches, and the schema line of that table. Never run a command against a database. When the severity rests on a table size that you could not see, say so in the evidence.

**Important when:** Two writers can break the invariant and write the wrong rows, or the migration takes a lock that stalls production. A cost that only grows with data is a nit.

**Why:** A missing lock corrupts data under load, and a locking migration takes the service down while it runs.

# No query per item where one query could serve all of them

**Check:** Look for a query per item, per batch, or per language that one query could serve. Look for a lazy load or a fallback lookup inside a loop. Follow the loop into the functions it calls, as the query is often there.

**Evidence:** The `path:line` of the loop and of the query inside it, and what bounds the number of iterations. When the severity rests on a table size that you could not see, say so in the evidence.

**Important when:** On a real path, the queries can make the request or job exceed the configured timeout, or stall the database for other users. A cost that only grows with data is a nit.

**Why:** A query per item turns one page load into hundreds of round trips as the data grows.

# Every list, cache or queue that grows has a limit

**Check:** Look for a list, a map, a cache, or a queue that the change adds to and that nothing caps, evicts, or drains. Find who adds to it and how often, and whether it lives longer than one request or job. This is not about micro-optimisation.

**Evidence:** The `path:line` where it grows, the `path:line` where it is created, and why nothing bounds it.

**Important when:** On a reachable path, it can grow until the process runs out of memory or crashes. A real risk that does not break anything today is a nit.

**Why:** A collection with no limit leaks memory until the process dies.

# Each read goes to the replica or the primary that it needs

**Check:** Find the replicas and the routing in the database config. For each new or changed read, check where it goes. Look for a read sent to the primary when a replica serves it, and for a read that must see a write it just made sent to a lagging replica.

**Evidence:** The `path:line` of the read, the config line that routes it, and, for a read after a write, the `path:line` of that write.

**Important when:** A read after a write goes to a lagging replica and returns the wrong rows. Otherwise, a read on the primary that a replica could serve is a nit.

**Why:** A read on a lagging replica shows users stale data, and needless reads on the primary take capacity from writes.

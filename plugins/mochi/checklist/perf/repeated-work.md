# Work that could run once does not repeat in a loop

**Check:** Look for work inside a loop that gives the same result on each pass and could run once before it: a parse, a compile, a lookup, a sort, a read of the same file. This is not about micro-optimisation: report only work whose cost matters at the sizes the loop sees.

**Evidence:** The `path:line` of the loop and of the repeated work, and why its result does not change between passes.

**Important when:** On a reachable path, the repeated work makes the request fail or crash, for example by a timeout. Otherwise it is a nit.

**Why:** Work repeated in a loop multiplies the cost of the loop for no gain.

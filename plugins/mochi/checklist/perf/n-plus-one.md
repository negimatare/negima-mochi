# No call per item where one call for all items would do

**Check:** Look for a call made once per item of a list, inside a loop, a `map`, or a `forEach`, where one call for all the items would do: a fetch, a lookup, a load, or a request to another service. Follow the loop into the functions it calls. This is not about micro-optimisation: report only a call count that grows with the input.

**Evidence:** The `path:line` of the loop and of the call inside it, and what bounds the number of items.

**Important when:** On a reachable path, the calls can make the request fail or crash, for example by a timeout. A real risk that does not break anything today is a nit.

**Why:** One call per item makes a request slower with every item and can overload the service it calls.

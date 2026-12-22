# Code that looks wired has a caller that reaches it

**Check:** For each export, function, route, handler, or registration that the change adds, or whose last user the diff removes, find a caller that reaches it. When you are given the output of the project's dead-code check, use it, but never run that check yourself; treat each item in it as a candidate, open it, and confirm it has no caller. A framework that wires by convention counts as a caller: route decorators, file-based routes, extra HTML entry pages, entry points, modules loaded by name from config. In a package published to a registry for others to import (for npm: not `"private": true`, with an `exports` field or a `publishConfig`; for PyPI: a release workflow that uploads it), an export that nothing inside it uses is public API, not dead code.

**Evidence:** A `git grep` of the name across the repository that shows no caller outside tests, the `git log -S<name> --oneline -3` output that shows whether it was left behind or is about to be wired, and the reason no convention wires it. When you cannot tell whether the package is published, say so in the evidence.

**Important when:** The code looks used, so a reader or a caller relies on it, but nothing reaches it. Plain dead code that misleads no one is cleanup, not a finding, not even a nit: for example, an exported constant that nothing reads.

**Why:** Code that looks wired but is not makes people believe a behaviour exists that never runs.

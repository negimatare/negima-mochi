# Code that nothing uses is gone

**Check:** Look for files, functions, exports, types, parameters or dependencies that nothing uses, unreachable branches, flags that never flip, production code that only tests or commented-out code call, and leftover debug output. Use the project's dead-code check output when the request gives it: each thing it lists is a lead, so confirm that it has no caller, as frameworks wire code that a tool cannot see (route decorators, entry pages, modules loaded by name). Without it, list each definition and export and grep its name outside tests. In a package published for others to import, an export that nothing inside uses is public API, not dead code.

**Evidence:** The `path:line` of the definition, and the search that found no caller (the tool's line, or the grep and its result).

**Important when:** Never: in an audit, plain dead code is a nit. In a review it is no finding at all, not even a nit: the tidier removes it. Code that looks used but is never reached is `code.looks-wired-but-dead`.

**Why:** Dead code is read, kept up to date and tested for nothing, and it hides what the area really does.

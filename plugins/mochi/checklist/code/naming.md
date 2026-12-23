# Names say what the code does, in the project's words

**Check:** Look for names that mislead, mix layers, or leak delivery order: step numbers, `V2`, `new`, `tmp`, story or ticket names, and old names left behind after a rename. Name by capability, in the project's domain vocabulary.

**Evidence:** The `path:line` of the name, what the code it names does, and the name you propose.

**Important when:** Never: a name that misleads is a nit, unless the wrong name hides a bug, which is then a bug finding.

**Why:** A misleading name sends the next change to the wrong place.

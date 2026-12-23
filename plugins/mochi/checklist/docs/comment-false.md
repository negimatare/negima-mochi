# Every comment states what the code under it does now

**Check:** For each comment that the diff adds or changes, and each comment above code that the diff changes, read what it names and check that its claim still matches the code. When the diff renames a concept, grep the old term across source, tests, and docs, and look for comments that still state the old behaviour (intentional history notes are fine).

**Evidence:** The `path:line` of the comment, and the `path:line` of the code that does something else. For a rename leftover, the grep that finds the old term.

**Important when:** The comment states something false about the code. A comment that is only noisy or a leftover term that states no behaviour is cleanup, not a finding.

**Why:** A false comment misleads the next reader more than no comment would.

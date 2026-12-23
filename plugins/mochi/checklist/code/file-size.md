# A file holds one concept, within the project's limit

**Check:** Look for a file over the project's limit: its linter's file-length rule (such as ESLint `max-lines`), else its `CLAUDE.md`, else a stack convention's limit, else 250 lines. Name the cohesive seam it would split on, one concept per module. With no seam, there is no finding.

**Evidence:** The `path` with its line count, the limit and where it comes from, and the line ranges of each concept.

**Important when:** Never: a long file is a nit unless its two concepts already change together by mistake.

**Why:** A file with two concepts makes each change read and risk both.

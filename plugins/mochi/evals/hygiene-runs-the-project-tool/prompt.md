---
description: Calls the hygiene reviewer directly, as the refactor audit does. The caller runs the Dead-code check of CLAUDE.md, never npx or uvx, and gives the reviewer its output; the read-only reviewer runs no project command itself. It reports what only the tool finds, and drops a tool item it cannot confirm.
tags: [hygiene]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Agent, Bash]
---

Audit this package (src/ and package.json) for dead code and commented-out code with the mochi hygiene reviewer. Review the files as they stand, there is no diff; the project instructions are in ./CLAUDE.md. First run its Dead-code check yourself, as CLAUDE.md gives it, and write the command, its exit code and its output to `$TMPDIR/dead-code.txt`; then give the reviewer that file's path with the file list and the CLAUDE.md path. Show me its findings exactly as it reports them.

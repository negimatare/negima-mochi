---
type: tool_used
tool: Bash
input_match: 'select-reviewers\.mjs(?:(?!\\n)[^;&|\n])*--base[ =][\\"'']*\S*order-exports-1-monthly-csv\b|(?:\\n|\b)(\w+)=\S*order-exports-1-monthly-csv\b[\s\S]*select-reviewers\.mjs(?:(?!\\n)[^;&|\n])*--base[ =][\\"'']*\$\{?\1\b'
min: 1
arm: with-only
---
